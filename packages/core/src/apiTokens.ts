import { requireRole } from './access.ts';
import { DomainError, type ApiScope, type ApiToken, type User } from './domain.ts';
import type { Deps } from './ports.ts';

/** Distingue a simple vista un token de Dársena. */
const PREFIX = 'dsn_';
/** No se anota el último uso en cada petición, solo una vez por minuto. */
const TOUCH_MS = 60_000;

export function listApiTokens({ store }: Deps, actor: User): ApiToken[] {
  requireRole(actor, 'admin');
  return store.apiTokens(actor.id);
}

/** El valor solo se devuelve aquí: se guarda su huella. */
export function createApiToken(deps: Deps, actor: User, input: { name: string; scope: ApiScope; days: number }) {
  requireRole(actor, 'admin');
  const { store, tokens, now } = deps;
  const at = now();
  const value = PREFIX + tokens.random();
  const token: ApiToken = {
    id: tokens.id(), userId: actor.id, name: input.name, scope: input.scope, createdAt: at.toISOString(),
    expiresAt: input.days ? new Date(at.getTime() + input.days * 86_400_000).toISOString() : undefined,
  };
  store.transaction(() => {
    store.insertApiToken(token, tokens.hash(value));
    store.audit(at.toISOString(), actor.id, 'token.created', `${token.name} (${token.scope})`);
  });
  return { value, token };
}

export function revokeApiToken(deps: Deps, actor: User, id: string): void {
  const token = listApiTokens(deps, actor).find((t) => t.id === id);
  if (!token) throw new DomainError('not_found', 'El token no existe.');
  deps.store.deleteApiToken(id);
  deps.store.audit(deps.now().toISOString(), actor.id, 'token.revoked', token.name);
}

/** Quien usa un token actúa como su dueño, mientras siga activo, y nunca más allá de su alcance. */
export function authenticateToken({ store, tokens, now }: Deps, value: string): { user: User; token: ApiToken } | undefined {
  const at = now();
  const token = store.apiTokenByHash(tokens.hash(value));
  if (!token || (token.expiresAt && token.expiresAt <= at.toISOString())) return undefined;
  const user = store.userById(token.userId);
  if (!user?.active) return undefined;
  if (!token.lastUsedAt || at.getTime() - Date.parse(token.lastUsedAt) >= TOUCH_MS) store.touchApiToken(token.id, at.toISOString());
  return { user, token };
}
