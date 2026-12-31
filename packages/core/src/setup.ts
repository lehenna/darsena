import { requireRole } from './access.ts';
import { DomainError, type GitHubApp, type User } from './domain.ts';
import type { Deps } from './ports.ts';

export const setupStatus = ({ store }: Deps) => ({ initialized: store.isInitialized(), hasOwner: store.countUsers() > 0 });

/**
 * Mientras no haya ningún usuario, crea un token de arranque nuevo para los logs.
 * Protege el asistente y el primer inicio de sesión frente a otros miembros del tailnet.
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
    throw new DomainError('invalid_token', 'El token de arranque no es válido.');
  }
}

export async function initialize(deps: Deps, token: string, app: GitHubApp): Promise<void> {
  const { store, github, now } = deps;
  checkBootstrapToken(deps, token);
  const already = () => new DomainError('already_initialized', 'El sistema ya está inicializado.');
  if (store.isInitialized()) throw already();

  const found = await github.describeApp(app.appId, app.privateKey);
  if (found.owner.toLowerCase() !== app.org.toLowerCase()) {
    throw new DomainError('invalid_app', `La GitHub App pertenece a "${found.owner}", no a "${app.org}".`);
  }
  if (found.clientId !== app.clientId) {
    throw new DomainError('invalid_app', 'El Client ID no corresponde a ese App ID.');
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
