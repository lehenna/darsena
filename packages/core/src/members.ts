import { atLeast, DomainError, type Role, type User } from './domain.ts';
import type { Deps } from './ports.ts';

/** Solo super_admin toca a admins; admin gestiona deployer y viewer. */
function ensureCanManage(actor: User, ...roles: Role[]) {
  if (actor.role === 'super_admin') return;
  if (actor.role !== 'admin' || roles.some((role) => atLeast(role, 'admin'))) {
    throw new DomainError('forbidden', 'Tu rol no permite esta acción.');
  }
}

function target({ store }: Deps, id: string): User {
  const user = store.userById(id);
  if (!user) throw new DomainError('not_found', 'El miembro no existe.');
  return user;
}

function keepOneOwner({ store }: Deps, user: User) {
  const others = store.users().filter((u) => u.id !== user.id && u.role === 'super_admin' && u.active);
  if (user.role === 'super_admin' && others.length === 0) {
    throw new DomainError('conflict', 'Siempre debe quedar al menos un super_admin.');
  }
}

export function listMembers({ store }: Deps, actor: User) {
  ensureCanManage(actor);
  return store.users().map((user) => ({ ...user, apps: store.grants(user.id) }));
}

/** Los accesos solo importan a quien no es admin. */
function grant({ store }: Deps, userId: string, apps: string[]) {
  const unknown = apps.find((id) => !store.app(id));
  if (unknown) throw new DomainError('not_found', 'La app no existe.');
  store.setGrants(userId, [...new Set(apps)]);
}

export async function addMember(deps: Deps, actor: User, login: string, role: Role, apps: string[] = []): Promise<User> {
  const { store, github, tokens, now } = deps;
  ensureCanManage(actor, role);
  const identity = await github.userByLogin(login);
  if (!identity) throw new DomainError('not_found', `No existe el usuario de GitHub "${login}".`);
  return store.transaction(() => {
    if (store.userByGithubId(identity.id)) throw new DomainError('conflict', 'Esa cuenta ya es miembro.');
    const at = now().toISOString();
    const user: User = { id: tokens.id(), githubId: identity.id, login: identity.login, name: identity.name, avatarUrl: identity.avatarUrl, role, active: true, createdAt: at };
    store.insertUser(user, actor.id);
    grant(deps, user.id, apps);
    store.audit(at, actor.id, 'member.added', `${user.login}:${role}`);
    return user;
  });
}

export function updateMember(deps: Deps, actor: User, id: string, change: { role?: Role; active?: boolean; apps?: string[] }): User {
  const { store, now } = deps;
  return store.transaction(() => {
    const user = target(deps, id);
    const next: User = { ...user, role: change.role ?? user.role, active: change.active ?? user.active };
    ensureCanManage(actor, user.role, next.role);
    if (next.role !== 'super_admin' || !next.active) keepOneOwner(deps, user);
    store.updateUser(next);
    if (change.apps) grant(deps, id, change.apps);
    if (!next.active) store.deleteUserSessions(id);
    store.audit(now().toISOString(), actor.id, 'member.updated', `${next.login}:${next.role}:${next.active ? 'activo' : 'inactivo'}`);
    return next;
  });
}

export function removeMember(deps: Deps, actor: User, id: string): void {
  const { store, now } = deps;
  store.transaction(() => {
    const user = target(deps, id);
    ensureCanManage(actor, user.role);
    keepOneOwner(deps, user);
    store.deleteUserSessions(id);
    store.deleteUser(id);
    store.audit(now().toISOString(), actor.id, 'member.removed', user.login);
  });
}
