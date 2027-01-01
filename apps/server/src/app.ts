import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import { addMemberSchema, apiTokenSchema, claimSchema, describeIssue, setupSchema, updateMemberSchema } from '@deploy/contracts';
import { tokenRefusal } from './apiAccess.ts';
import { catalogRoutes } from './catalog.ts';
import {
  addMember, authenticate, authenticateToken, checkBootstrapToken, createApiToken, listApiTokens, revokeApiToken, DomainError, initialize, listMembers, removeMember,
  msg, render, SESSION_DAYS, setupStatus, signIn, signOut, updateMember, type Deps, type ErrorCode, type Message, type User,
} from '@deploy/core';

/** Every error carries its English text and, apart, what an interface needs to translate it. */
const failure = (code: string, detail: Message) => ({ error: { code, message: render(detail), detail } });

const STATUS: Record<ErrorCode, 400 | 401 | 403 | 404 | 409 | 422 | 502> = {
  invalid_token: 403, already_initialized: 409, not_initialized: 409, invalid_app: 422,
  not_allowed: 403, claim_required: 403, forbidden: 403, not_found: 404, conflict: 409, value_required: 422, github_error: 502,
  confirmation_required: 422, image_missing: 422, docker_error: 502, domain_not_allowed: 422, invalid_config: 422, blobgate_error: 502,
};

export function createApp(deps: Deps, options: { publicUrl: string }) {
  const { publicUrl } = options;
  const callbackUrl = `${publicUrl}/api/v1/auth/github/callback`;
  const cookie = { httpOnly: true, sameSite: 'Lax', path: '/', secure: publicUrl.startsWith('https:') } as const;

  const app = new Hono<{ Variables: { user: User } }>();
  app.use(secureHeaders({
    strictTransportSecurity: false,
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", 'data:', 'https://avatars.githubusercontent.com'],
      frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'self'"],
    },
  }));

  app.onError((error, c) => {
    if (error instanceof DomainError) return c.json(failure(error.code, error.detail), STATUS[error.code]);
    if (error instanceof z.ZodError) return c.json(failure('invalid_input', describeIssue(error.issues[0]!)), 422);
    console.error(error);
    return c.json(failure('internal', msg('Internal error.')), 500);
  });

  const api = new Hono<{ Variables: { user: User } }>();
  const small = bodyLimit({ maxSize: 512 * 1024 });
  // A database dump is the only large body; it is held in memory while it is loaded.
  const dump = bodyLimit({ maxSize: 128 * 1024 * 1024 });
  api.use((c, next) => (c.req.path.endsWith('/import') ? dump(c, next) : small(c, next)));
  // With a session, every mutation must come from our own interface. A browser never
  // sends a token by itself: there is no origin to check.
  const bearer = (c: Context) => /^Bearer +(\S+)$/i.exec(c.req.header('authorization') ?? '')?.[1];
  api.use(async (c, next) => {
    c.header('cache-control', 'no-store');
    if (!['GET', 'HEAD'].includes(c.req.method) && !bearer(c) && c.req.header('origin') !== publicUrl) {
      return c.json(failure('bad_origin', msg('Open the panel from {url}.', { url: publicUrl })), 403);
    }
    await next();
  });

  const body = async <T extends z.ZodType>(c: Context, schema: T): Promise<z.output<T>> => schema.parse(await c.req.json().catch(() => ({})));
  const claimFor = (c: Context, token: string) => setCookie(c, 'claim', token, { ...cookie, maxAge: 1800 });

  api.get('/setup/status', (c) => {
    const denied = getCookie(c, 'denied');
    if (denied) deleteCookie(c, 'denied', cookie);
    return c.json({ ...setupStatus(deps), callbackUrl, ...(denied && { denied: JSON.parse(denied) as Message }) });
  });
  api.post('/setup', async (c) => {
    const { token, ...githubApp } = await body(c, setupSchema);
    await initialize(deps, token, githubApp);
    claimFor(c, token);
    return c.body(null, 204);
  });
  api.post('/setup/claim', async (c) => {
    const { token } = await body(c, claimSchema);
    checkBootstrapToken(deps, token);
    claimFor(c, token);
    return c.body(null, 204);
  });

  const installed = () => {
    const githubApp = deps.store.githubApp();
    if (!githubApp) throw new DomainError('not_initialized', 'The initial setup is not complete.');
    return githubApp;
  };

  api.get('/auth/github', (c) => {
    const state = deps.tokens.random();
    const verifier = deps.tokens.random();
    setCookie(c, 'oauth', `${state}.${verifier}`, { ...cookie, maxAge: 600 });
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    return c.redirect(deps.github.authorizeUrl({ clientId: installed().clientId, redirectUri: callbackUrl, state, challenge }));
  });

  api.get('/auth/github/callback', async (c) => {
    const [state, verifier] = (getCookie(c, 'oauth') ?? '').split('.');
    deleteCookie(c, 'oauth', cookie);
    const code = c.req.query('code');
    // The reason goes in a short-lived cookie and the panel shows it in the person's language.
    const denied = (detail: Message, status: 403 | 502) => {
      setCookie(c, 'denied', JSON.stringify(detail), { ...cookie, maxAge: 60 });
      return c.html('<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/"><title>Access denied</title><a href="/">Access denied</a>', status);
    };
    if (!code || !state || !verifier || !deps.tokens.equals(state, c.req.query('state') ?? '')) {
      return denied(msg('The sign-in expired or is not valid. Try again.'), 403);
    }
    try {
      const { clientId, clientSecret } = installed();
      const identity = await deps.github.identify({ clientId, clientSecret, code, verifier, redirectUri: callbackUrl });
      const { session } = signIn(deps, identity, getCookie(c, 'claim'));
      deleteCookie(c, 'claim', cookie);
      setCookie(c, 'session', session, { ...cookie, maxAge: SESSION_DAYS * 86_400 });
      return c.redirect('/');
    } catch (error) {
      if (error instanceof DomainError) return denied(error.detail, error.code === 'github_error' ? 502 : 403);
      throw error;
    }
  });

  api.use(async (c, next) => {
    const value = bearer(c);
    if (value) {
      const found = authenticateToken(deps, value);
      if (!found) return c.json(failure('unauthenticated', msg('The token is not valid or has expired.')), 401);
      const path = c.req.path.slice('/api/v1'.length);
      const refusal = tokenRefusal(found.token.scope, c.req.method, path);
      if (refusal) return c.json(failure('forbidden', refusal), 403);
      if (!['GET', 'HEAD'].includes(c.req.method)) deps.store.audit(deps.now().toISOString(), found.user.id, 'token.request', `${found.token.name}: ${c.req.method} ${path}`);
      c.set('user', found.user);
      return next();
    }
    const user = authenticate(deps, getCookie(c, 'session'));
    if (!user) return c.json(failure('unauthenticated', msg('Sign in.')), 401);
    c.set('user', user);
    await next();
  });

  const member = ({ id, login, name, avatarUrl, role, active, createdAt }: User) => ({ id, login, name, avatarUrl, role, active, createdAt });

  api.get('/me', (c) => c.json(member(c.get('user'))));
  api.post('/auth/logout', (c) => {
    signOut(deps, getCookie(c, 'session'));
    deleteCookie(c, 'session', cookie);
    return c.body(null, 204);
  });
  api.get('/members', (c) => c.json(listMembers(deps, c.get('user')).map((m) => ({ ...member(m), apps: m.apps }))));
  api.post('/members', async (c) => {
    const input = await body(c, addMemberSchema);
    return c.json(member(await addMember(deps, c.get('user'), input.login, input.role, input.apps)), 201);
  });
  api.patch('/members/:id', async (c) => c.json(member(updateMember(deps, c.get('user'), c.req.param('id'), await body(c, updateMemberSchema)))));
  api.delete('/members/:id', (c) => {
    removeMember(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/tokens', (c) => c.json(listApiTokens(deps, c.get('user'))));
  api.post('/tokens', async (c) => c.json(createApiToken(deps, c.get('user'), await body(c, apiTokenSchema)), 201));
  api.delete('/tokens/:id', (c) => {
    revokeApiToken(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  catalogRoutes(api, deps, body);
  api.all('*', (c) => c.json(failure('not_found', msg('It does not exist.')), 404));

  app.route('/api/v1', api);
  return app;
}
