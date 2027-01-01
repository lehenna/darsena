import { requireApp, requireEnvironment, requireRole } from './access.ts';
import { DomainError, type BlobgateAccess, type Environment, type User } from './domain.ts';
import { msg } from './message.ts';
import type { Deps } from './ports.ts';

const settingKey = (appId: string, environment: Environment) => `blobgate:${appId}:${environment}`;

export function blobgateAccess({ store }: Deps, appId: string, environment: Environment): BlobgateAccess | undefined {
  const raw = store.secretSetting(settingKey(appId, environment));
  return raw ? (JSON.parse(raw) as BlobgateAccess) : undefined;
}

interface Bucket { id: number; name: string }
interface Space { slug: string; name: string; active: boolean }

const buckets = (deps: Deps, access: BlobgateAccess) => deps.blobgate.call<Bucket[]>(access, 'GET', '/buckets');

function requireBlobgate(deps: Deps, actor: User, appId: string, environment: Environment) {
  requireRole(actor, 'admin');
  requireEnvironment(deps, environment);
  const app = requireApp(deps, actor, appId);
  if (app.repo !== 'service:blobgate') throw new DomainError('invalid_config', 'This app is not a Blobgate.');
  return app;
}

/** Checks that the token works before saving it. The token is never shown again. */
export async function saveBlobgateAccess(deps: Deps, actor: User, appId: string, environment: Environment, access: BlobgateAccess) {
  const app = requireBlobgate(deps, actor, appId, environment);
  await buckets(deps, access);
  deps.store.saveSecretSetting(settingKey(appId, environment), JSON.stringify(access));
  deps.store.audit(deps.now().toISOString(), actor.id, 'blobgate.connected', `${app.slug}:${environment}`);
}

export function removeBlobgateAccess(deps: Deps, actor: User, appId: string, environment: Environment) {
  const app = requireBlobgate(deps, actor, appId, environment);
  deps.store.saveSecretSetting(settingKey(appId, environment), undefined);
  deps.store.audit(deps.now().toISOString(), actor.id, 'blobgate.disconnected', `${app.slug}:${environment}`);
}

export async function blobgateSummary(deps: Deps, actor: User, appId: string, environment: Environment) {
  requireBlobgate(deps, actor, appId, environment);
  const access = blobgateAccess(deps, appId, environment);
  if (!access) return { configured: false, buckets: [], spaces: [] };
  const [found, spaces] = await Promise.all([buckets(deps, access), deps.blobgate.call<Space[]>(access, 'GET', '/apps')]);
  return {
    configured: true, url: access.url,
    buckets: found.map(({ id, name }) => ({ id, name })),
    spaces: spaces.map(({ slug, name, active }) => ({ slug, name, active })),
  };
}

interface BlobgateUser { id: number; username: string; apiOnly: boolean }

const findUser = async (deps: Deps, access: BlobgateAccess, username: string) =>
  (await deps.blobgate.call<BlobgateUser[]>(access, 'GET', '/users')).find((u) => u.username === username && u.apiOnly);

/**
 * Leaves in Blobgate the app's space, a passwordless user with permissions on it
 * and a new token. Repeating it reuses what already exists.
 */
export async function provisionSpace(deps: Deps, access: BlobgateAccess, slug: string, bucketId: number | undefined) {
  const call = <T>(method: string, path: string, body?: object) => deps.blobgate.call<T>(access, method, path, body);
  if (!(await call<Space[]>('GET', '/apps')).some((s) => s.slug === slug)) {
    const available = await buckets(deps, access);
    const bucket = bucketId ?? (available.length === 1 ? available[0]!.id : undefined);
    if (bucket === undefined) {
      throw new DomainError('value_required', available.length ? msg('Choose which bucket to store the files in.') : msg('Add a bucket in that Blobgate first.'));
    }
    await call('POST', '/apps', { slug, name: slug, bucketId: bucket });
  }
  const userId = (await findUser(deps, access, slug))?.id ?? (await call<{ id: number }>('POST', '/users', { username: slug })).id;
  await call('PUT', `/users/${userId}/grants/${slug}`, { read: true, write: true, delete: true, manage: false });
  return (await call<{ token: string }>('POST', `/users/${userId}/tokens`, { name: 'darsena' })).token;
}

/** Removes the user and with it its tokens. The space and its files stay. */
export async function removeSpaceUser(deps: Deps, access: BlobgateAccess, username: string) {
  const user = await findUser(deps, access, username);
  if (user) await deps.blobgate.call(access, 'DELETE', `/users/${user.id}`);
}
