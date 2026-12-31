import type { LocalImage } from './domain.ts';
import type { Deps } from './ports.ts';

/** "used" son los ids y referencias que usa algún servicio o contenedor. */
export const isImageUsed = (image: LocalImage, used: string[]) => used.includes(image.id) || image.refs.some((ref) => used.some((u) => (ref.includes('@')
  ? u.endsWith(ref.slice(ref.indexOf('@')))
  : u === ref || u.startsWith(`${ref}@`))));

export const RETENTION_MS = 60 * 60_000;

/**
 * Borra las imágenes de los componentes que llevan más de una hora sin uso.
 * Nunca toca imágenes ajenas al panel ni las que usa un servicio o contenedor.
 * `unusedSince` lo conserva quien llama; al reiniciar, el plazo empieza de nuevo.
 */
export async function collectImages(deps: Deps, unusedSince: Map<string, number>, retention = RETENTION_MS): Promise<string[]> {
  const { store, docker, now } = deps;
  const at = now().getTime();
  await docker.pruneContainers(new Date(at - retention));

  const managed = new Set(
    store.projects().flatMap((p) => store.apps(p.id)).flatMap((a) => store.components(a.id)).map((c) => c.image),
  );
  const used = await docker.usedImages();
  const removed: string[] = [];
  const seen = new Set<string>();

  for (const image of await docker.images()) {
    seen.add(image.id);
    if (!managed.has(image.repository) || isImageUsed(image, used)) {
      unusedSince.delete(image.id);
      continue;
    }
    const since = unusedSince.get(image.id) ?? at;
    unusedSince.set(image.id, since);
    if (at - since >= retention && (await docker.removeImage(image.id))) {
      unusedSince.delete(image.id);
      removed.push(image.refs[0] ?? image.id);
    }
  }
  for (const id of unusedSince.keys()) if (!seen.has(id)) unusedSince.delete(id);
  return removed;
}
