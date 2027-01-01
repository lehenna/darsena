import type { LocalImage } from './domain.ts';
import type { Deps } from './ports.ts';

/** "used" holds the ids and references used by some service or container. */
export const isImageUsed = (image: LocalImage, used: string[]) => used.includes(image.id) || image.refs.some((ref) => used.some((u) => (ref.includes('@')
  ? u.endsWith(ref.slice(ref.indexOf('@')))
  : u === ref || u.startsWith(`${ref}@`))));

export const RETENTION_MS = 60 * 60_000;

/**
 * Deletes component images that have gone unused for more than an hour.
 * It never touches images foreign to the panel or those a service or container uses.
 * The caller keeps `unusedSince`; after a restart the clock starts again.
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
