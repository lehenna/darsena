import { requireRole } from './access.ts';
import { DomainError, type User } from './domain.ts';
import { nextRun, objectUrl } from './jobs.ts';
import type { Deps } from './ports.ts';

const KEEP = 14;

export const auditLog = ({ store }: Deps, actor: User) => {
  requireRole(actor, 'admin');
  return store.auditLog(300);
};

/** Neither the token nor the passphrase leaves the server. */
export function panelBackupSettings({ store }: Deps, actor: User) {
  requireRole(actor, 'super_admin');
  const current = store.panelBackup();
  if (!current) return { configured: false as const };
  const { s3, time, nextRunAt, last } = current;
  return { configured: true as const, url: s3.url, app: s3.app, prefix: s3.prefix, time, nextRunAt, last };
}

export function savePanelBackup(deps: Deps, actor: User, input: { url: string; app: string; prefix: string; token?: string; passphrase?: string; time: string }) {
  requireRole(actor, 'super_admin');
  const current = deps.store.panelBackup();
  const same = current?.s3.url === input.url && current.s3.app === input.app;
  const token = input.token || (same ? current.s3.token : undefined);
  const passphrase = input.passphrase || current?.passphrase;
  if (!token) throw new DomainError('value_required', 'Enter the Blobgate token.');
  if (!passphrase) throw new DomainError('value_required', 'Enter the encryption passphrase.');
  deps.store.savePanelBackup({
    s3: { url: input.url, app: input.app, prefix: input.prefix, token }, passphrase, time: input.time,
    nextRunAt: nextRun({ kind: 'daily', time: input.time }, deps.now()), copies: same ? current.copies : [], last: current?.last,
  });
  deps.store.audit(deps.now().toISOString(), actor.id, 'panel.backup_settings', input.app);
}

let busy = false;
export async function runPanelBackup(deps: Deps) {
  const current = deps.store.panelBackup();
  if (!current || busy) return;
  busy = true;
  try {
    const at = deps.now();
    const { s3 } = current;
    const file = `${at.toISOString().replace(/[-:]/g, '').slice(0, 15)}.enc`;
    const path = [s3.prefix.replace(/^\/+|\/+$/g, ''), 'panel', file].filter(Boolean).join('/');
    let result: { ok: boolean; log: string };
    try {
      result = await deps.runner.upload(objectUrl(s3, path), s3.token, deps.panelSnapshot(current.passphrase));
    } catch (error) {
      result = { ok: false, log: error instanceof Error ? error.message : 'Error' };
    }
    const copies = result.ok ? [...current.copies, path] : [...current.copies];
    while (copies.length > KEEP) {
      const removed = await deps.runner.removeObject(objectUrl(s3, copies[0]!), s3.token);
      if (!removed.ok) break;
      copies.shift();
    }
    // Read again in case the settings changed while it was uploading.
    const latest = deps.store.panelBackup()!;
    deps.store.savePanelBackup({ ...latest, copies, last: { at: at.toISOString(), ok: result.ok, log: result.log.replaceAll(s3.token, '***').slice(-2000) } });
  } finally {
    busy = false;
  }
}

export function startPanelBackup(deps: Deps, actor: User) {
  requireRole(actor, 'super_admin');
  if (!deps.store.panelBackup()) throw new DomainError('not_found', 'The panel backup is not configured.');
  return { done: runPanelBackup(deps) };
}

export async function panelTick(deps: Deps) {
  const current = deps.store.panelBackup();
  if (!current || Date.parse(current.nextRunAt) > deps.now().getTime()) return;
  deps.store.savePanelBackup({ ...current, nextRunAt: nextRun({ kind: 'daily', time: current.time }, deps.now()) });
  await runPanelBackup(deps);
}
