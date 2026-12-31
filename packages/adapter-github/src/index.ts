import { createPrivateKey, createSign } from 'node:crypto';
import { DomainError, type GitHubGateway } from '@deploy/core';

export { ghcrRegistry } from './registry.ts';

/** Solo se aceptan avatares del dominio que permite la CSP. */
const profile = (user: { id: unknown; login: unknown; name?: unknown; avatar_url?: unknown }) => ({
  id: Number(user.id),
  login: String(user.login),
  name: user.name ? String(user.name) : undefined,
  avatarUrl: String(user.avatar_url ?? '').startsWith('https://avatars.githubusercontent.com/') ? String(user.avatar_url) : undefined,
});

export interface GitHubUrls { web: string; api: string }
export const GITHUB: GitHubUrls = { web: 'https://github.com', api: 'https://api.github.com' };

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appJwt(appId: number, privateKey: string, now = Date.now()): string {
  let key;
  try {
    key = createPrivateKey(privateKey);
  } catch {
    throw new DomainError('invalid_app', 'La clave privada no es un PEM válido.');
  }
  const seconds = Math.floor(now / 1000);
  const body = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iat: seconds - 60, exp: seconds + 540, iss: String(appId) })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key, 'base64url')}`;
}

export function githubGateway(urls: GitHubUrls = GITHUB): GitHubGateway {
  async function call(url: string, init: RequestInit = {}) {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'deploy-dashboard', ...init.headers },
    }).catch(() => {
      throw new DomainError('github_error', 'No se pudo conectar con GitHub.');
    });
    return { status: response.status, ok: response.ok, body: (await response.json().catch(() => ({}))) as any };
  }

  /** Token de la instalación que cubre ese repositorio. */
  async function repoToken(appId: number, privateKey: string, repo: string) {
    const headers = { authorization: `Bearer ${appJwt(appId, privateKey)}` };
    const installation = await call(`${urls.api}/repos/${repo}/installation`, { headers });
    if (!installation.ok) throw new DomainError('github_error', `La GitHub App no está instalada en ${repo}.`);
    const token = await call(`${urls.api}/app/installations/${installation.body.id}/access_tokens`, { method: 'POST', headers });
    if (!token.ok) throw new DomainError('github_error', 'No se pudo obtener acceso al repositorio.');
    return { authorization: `Bearer ${token.body.token}` };
  }

  return {
    async checks(appId, privateKey, repo, sha) {
      const list = await call(`${urls.api}/repos/${repo}/commits/${sha}/check-runs?per_page=100`, { headers: await repoToken(appId, privateKey, repo) });
      if (!list.ok) throw new DomainError('github_error', 'No se pudo leer el CI. La App necesita el permiso Checks: read.');
      const runs = list.body.check_runs as { name: string; status: string; conclusion: string | null }[];
      if (!runs.length) return { ok: false, detail: 'ese commit no tiene ninguna comprobación.' };
      if (list.body.total_count > runs.length) return { ok: false, detail: 'tiene más de 100 comprobaciones y no se pueden revisar todas.' };
      const bad = runs.filter((r) => r.status !== 'completed' || !['success', 'neutral', 'skipped'].includes(r.conclusion ?? ''));
      return { ok: !bad.length, detail: bad.map((r) => `${r.name} (${r.conclusion ?? r.status})`).join(', ') };
    },
    async cloneToken(appId, privateKey, repo) {
      return (await repoToken(appId, privateKey, repo)).authorization.slice('Bearer '.length);
    },
    async releases(appId, privateKey, repo) {
      const list = await call(`${urls.api}/repos/${repo}/releases?per_page=50`, { headers: await repoToken(appId, privateKey, repo) });
      if (!list.ok) throw new DomainError('github_error', 'No se pudieron leer las releases. La App necesita el permiso Contents: read.');
      return (list.body as any[]).filter((r) => !r.draft).map((r) => ({
        tag: String(r.tag_name), name: String(r.name || r.tag_name), publishedAt: String(r.published_at), prerelease: Boolean(r.prerelease),
      }));
    },
    async file(appId, privateKey, repo, path) {
      const headers = await repoToken(appId, privateKey, repo);
      const response = await fetch(`${urls.api}/repos/${repo}/contents/${path}`, {
        signal: AbortSignal.timeout(10_000),
        headers: { ...headers, accept: 'application/vnd.github.raw+json', 'user-agent': 'deploy-dashboard' },
      }).catch(() => undefined);
      return response?.ok ? (await response.text()).slice(0, 100_000) : undefined;
    },

    async commitOf(appId, privateKey, repo, ref) {
      const commit = await call(`${urls.api}/repos/${repo}/commits/${encodeURIComponent(ref)}`, { headers: await repoToken(appId, privateKey, repo) });
      if (!commit.ok) throw new DomainError('github_error', `No se encontró el commit de ${ref}.`);
      return String(commit.body.sha);
    },
    async describeApp(appId, privateKey) {
      const { ok, body } = await call(`${urls.api}/app`, { headers: { authorization: `Bearer ${appJwt(appId, privateKey)}` } });
      if (!ok) throw new DomainError('invalid_app', 'GitHub rechazó el App ID o la clave privada.');
      return { owner: String(body.owner?.login), clientId: String(body.client_id) };
    },
    authorizeUrl({ clientId, redirectUri, state, challenge }) {
      const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: 'S256' });
      return `${urls.web}/login/oauth/authorize?${query}`;
    },
    async identify({ clientId, clientSecret, code, verifier, redirectUri }) {
      const token = await call(`${urls.web}/login/oauth/access_token`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, redirect_uri: redirectUri }),
      });
      if (!token.body.access_token) throw new DomainError('github_error', 'GitHub no aceptó el inicio de sesión. Revisa el Client Secret y la URL de callback.');
      const user = await call(`${urls.api}/user`, { headers: { authorization: `Bearer ${token.body.access_token}` } });
      if (!user.ok) throw new DomainError('github_error', 'No se pudo leer el usuario de GitHub.');
      return profile(user.body);
    },
    async repos(appId, privateKey) {
      const asApp = { authorization: `Bearer ${appJwt(appId, privateKey)}` };
      const installations = await call(`${urls.api}/app/installations?per_page=100`, { headers: asApp });
      if (!installations.ok) throw new DomainError('github_error', 'No se pudieron leer las instalaciones de la App.');
      const repos: { fullName: string; private: boolean }[] = [];
      for (const { id } of installations.body as { id: number }[]) {
        const token = await call(`${urls.api}/app/installations/${id}/access_tokens`, { method: 'POST', headers: asApp });
        if (!token.ok) continue; // instalación suspendida
        for (let page = 1; page <= 10; page++) {
          const list = await call(`${urls.api}/installation/repositories?per_page=100&page=${page}`, { headers: { authorization: `Bearer ${token.body.token}` } });
          if (!list.ok) throw new DomainError('github_error', 'No se pudieron leer los repositorios.');
          repos.push(...list.body.repositories.map((r: any) => ({ fullName: String(r.full_name), private: Boolean(r.private) })));
          if (list.body.repositories.length < 100) break;
        }
      }
      return repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
    },
    async userByLogin(login) {
      const { status, ok, body } = await call(`${urls.api}/users/${encodeURIComponent(login)}`);
      if (status === 404) return undefined;
      if (!ok) throw new DomainError('github_error', 'GitHub no respondió a la búsqueda del usuario.');
      return body.type === 'User' ? profile(body) : undefined;
    },
  };
}
