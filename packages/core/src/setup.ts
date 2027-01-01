import { requireRole } from './access.ts';
import { DomainError, type GitHubApp, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export const setupStatus = ({ store }: Deps) => ({ initialized: store.isInitialized(), hasOwner: store.countUsers() > 0 });

/**
 * While there are no users, creates a new setup token for the logs.
 * It protects the wizard and the first sign-in from other members of the tailnet.
 */
export function issueBootstrapToken({ store, tokens }: Deps): string | undefined {
  if (store.countUsers() > 0) return undefined;
  const token = tokens.random();
  store.setBootstrapHash(tokens.hash(token));
  return token;
}

export function checkBootstrapToken({ store, tokens }: Deps, token: string | undefined): void {
  const expected = store.bootstrapHash();
  if (!token || !expected || !tokens.equals(tokens.hash(token), expected)) {
    throw new DomainError('invalid_token', 'The setup token is not valid.');
  }
}

export async function initialize(deps: Deps, token: string, app: GitHubApp): Promise<void> {
  const { store, github, now } = deps;
  checkBootstrapToken(deps, token);
  const already = () => new DomainError('already_initialized', 'The system is already set up.');
  if (store.isInitialized()) throw already();

  const found = await github.describeApp(app.appId, app.privateKey);
  if (found.owner.toLowerCase() !== app.org.toLowerCase()) {
    throw new DomainError('invalid_app', 'The GitHub App belongs to "{owner}", not to "{org}".', { owner: found.owner, org: app.org });
  }
  if (found.clientId !== app.clientId) {
    throw new DomainError('invalid_app', 'The Client ID does not match that App ID.');
  }
  store.transaction(() => {
    if (store.isInitialized()) throw already();
    store.saveInstallation(app);
    store.audit(now().toISOString(), undefined, 'setup.completed', app.org);
  });
}

export function registrySettings({ store }: Deps, actor: User) {
  requireRole(actor, 'admin');
  const app = store.githubApp();
  return { user: app?.registryUser, hasToken: Boolean(app?.registryToken) };
}

export function updateRegistry({ store, now }: Deps, actor: User, user: string, token: string) {
  requireRole(actor, 'super_admin');
  store.saveRegistry(user, token);
  store.audit(now().toISOString(), actor.id, 'settings.registry', user);
}
