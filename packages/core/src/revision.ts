import type { ServiceSpec } from './domain.ts';
import type { Deps } from './ports.ts';

export const REVISION_LABEL = 'darsena.revision';

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)]));
};

/**
 * Identifies what a container runs. Deploying the same revision again restarts nothing, so
 * what changes on every deploy, or does not reach the container, stays out.
 */
export function revisionOf({ tokens }: Deps, { labels: _labels, replicas: _replicas, releaseCommand: _release, ...container }: ServiceSpec) {
  return tokens.hash(JSON.stringify(sorted(container))).replace(/[^a-z0-9]/gi, '').slice(0, 16).toLowerCase();
}
