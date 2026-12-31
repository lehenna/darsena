import { DomainError, type GitHubIdentity, type User } from './domain.ts';
import type { Deps } from './ports.ts';
import { checkBootstrapToken } from './setup.ts';

export const SESSION_DAYS = 7;

export function signIn(deps: Deps, identity: GitHubIdentity, claim: string | undefined): { user: User; session: string } {
  const { store, tokens, now } = deps;
  return store.transaction(() => {
    const at = now();
    let user = store.userByGithubId(identity.id);

    if (store.countUsers() === 0) {
      try {
        checkBootstrapToken(deps, claim);
      } catch {
        throw new DomainError('claim_required', 'El primer inicio de sesión requiere el token de arranque.');
      }
      user = { id: tokens.id(), githubId: identity.id, login: identity.login, role: 'super_admin', active: true, createdAt: at.toISOString() };
      store.insertUser(user);
      store.setBootstrapHash(undefined);
      store.audit(at.toISOString(), user.id, 'member.owner_created', identity.login);
    }

    if (!user?.active) throw new DomainError('not_allowed', 'Esta cuenta de GitHub no está autorizada.');
    const { login, name, avatarUrl } = identity;
    if (user.login !== login || user.name !== name || user.avatarUrl !== avatarUrl) {
      user = { ...user, login, name, avatarUrl };
      store.updateUser(user);
    }

    const session = tokens.random();
    const expires = new Date(at.getTime() + SESSION_DAYS * 86_400_000).toISOString();
    store.insertSession(tokens.hash(session), user.id, expires);
    store.audit(at.toISOString(), user.id, 'auth.signed_in', user.login);
    return { user, session };
  });
}

export function authenticate({ store, tokens, now }: Deps, session: string | undefined): User | undefined {
  if (!session) return undefined;
  const user = store.sessionUser(tokens.hash(session), now().toISOString());
  return user?.active ? user : undefined;
}

export function signOut({ store, tokens }: Deps, session: string | undefined): void {
  if (session) store.deleteSession(tokens.hash(session));
}
