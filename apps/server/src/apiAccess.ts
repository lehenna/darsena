import type { ApiScope } from '@deploy/core';

// Lo que un token nunca hace, sea cual sea su alcance: dar accesos a personas o a
// programas, y cambiar dónde van las copias y credenciales del propio panel.
const NEVER: RegExp[] = [/^\/(members|tokens|auth)(\/|$)/, /^\/nodes\/join$/];
const NEVER_WRITE: RegExp[] = [/^\/settings(\/|$)/, /^\/apps\/[^/]+\/[^/]+\/blobgate$/];

/** Poner en marcha lo que ya está configurado. */
const DEPLOY: RegExp[] = [
  /^\/apps\/[^/]+\/[^/]+\/(deployments|restart)$/, /^\/deployments\/[^/]+\/rollback$/,
  /^\/projects\/[^/]+\/[^/]+\/deploy-pending$/, /^\/jobs\/[^/]+\/run$/,
];

/** Por qué un token con ese alcance no puede hacer la petición; nada si puede. */
export function tokenRefusal(scope: ApiScope, method: string, path: string): string | undefined {
  const reading = method === 'GET' || method === 'HEAD';
  if (NEVER.some((r) => r.test(path)) || (!reading && NEVER_WRITE.some((r) => r.test(path)))) {
    return 'Esto solo lo puede hacer una persona con sesión, no un token.';
  }
  // Borrar un volumen son datos perdidos: solo una persona.
  if (method === 'DELETE' && path.startsWith('/resources/volumes/')) return 'Los volúmenes solo los borra una persona con sesión.';
  if (reading || scope === 'full') return undefined;
  if (scope === 'read') return 'Este token solo puede leer.';
  return DEPLOY.some((r) => r.test(path)) ? undefined : 'Este token solo puede leer y desplegar.';
}
