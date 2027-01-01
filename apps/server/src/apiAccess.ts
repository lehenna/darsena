import { msg, type ApiScope } from '@deploy/core';

// What a token never does, whatever its scope: give access to people or programs,
// and change where the panel's own backups and credentials go.
const NEVER: RegExp[] = [/^\/(members|tokens|auth)(\/|$)/, /^\/nodes\/join$/];
const NEVER_WRITE: RegExp[] = [/^\/settings(\/|$)/, /^\/apps\/[^/]+\/[^/]+\/blobgate$/];

/** Putting to run what is already configured. */
const DEPLOY: RegExp[] = [
  /^\/apps\/[^/]+\/[^/]+\/(deployments|restart)$/, /^\/deployments\/[^/]+\/rollback$/,
  /^\/projects\/[^/]+\/[^/]+\/deploy-pending$/, /^\/jobs\/[^/]+\/run$/,
];

/** Why a token with that scope cannot make the request; nothing if it can. */
export function tokenRefusal(scope: ApiScope, method: string, path: string): string | undefined {
  const reading = method === 'GET' || method === 'HEAD';
  if (NEVER.some((r) => r.test(path)) || (!reading && NEVER_WRITE.some((r) => r.test(path)))) {
    return msg('Only a signed-in person can do this, not a token.');
  }
  // Deleting a volume loses data: only a person.
  if (method === 'DELETE' && path.startsWith('/resources/volumes/')) return msg('Only a signed-in person can delete volumes.');
  if (reading || scope === 'full') return undefined;
  if (scope === 'read') return msg('This token can only read.');
  return DEPLOY.some((r) => r.test(path)) ? undefined : msg('This token can only read and deploy.');
}
