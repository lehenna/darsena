import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

// Format: magic, salt, iv, tag and the content encrypted with AES-256-GCM.
const MAGIC = Buffer.from('DARSENA001');
const key = (passphrase: string, salt: Uint8Array) => scryptSync(passphrase, salt, 32, { N: 2 ** 15, maxmem: 64 * 1024 * 1024 });

export function pack(files: Record<string, Uint8Array>, passphrase: string): Uint8Array {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(passphrase, salt), iv);
  const plain = gzipSync(JSON.stringify(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, Buffer.from(data).toString('base64')]))));
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([MAGIC, salt, iv, cipher.getAuthTag(), body]);
}

export function unpack(data: Uint8Array, passphrase: string): Record<string, Buffer> {
  const buffer = Buffer.from(data);
  if (!buffer.subarray(0, 10).equals(MAGIC)) throw new Error('This is not a panel backup.');
  const decipher = createDecipheriv('aes-256-gcm', key(passphrase, buffer.subarray(10, 26)), buffer.subarray(26, 38));
  decipher.setAuthTag(buffer.subarray(38, 54));
  const plain = gunzipSync(Buffer.concat([decipher.update(buffer.subarray(54)), decipher.final()]));
  return Object.fromEntries(Object.entries(JSON.parse(plain.toString()) as Record<string, string>).map(([name, value]) => [name, Buffer.from(value, 'base64')]));
}

export function panelSnapshot(store: { snapshot(to: string): void }, databasePath: string, masterKey: Uint8Array, passphrase: string) {
  const copy = join(databasePath + '.snapshot-' + randomBytes(6).toString('hex'));
  try {
    store.snapshot(copy);
    return pack({ 'dashboard.db': readFileSync(copy), 'master.key': masterKey }, passphrase);
  } finally {
    rmSync(copy, { force: true });
  }
}

/** Leaves the database and the key in an empty folder; it never overwrites. */
export function restorePanel(file: string, directory: string, passphrase: string) {
  for (const [name, data] of Object.entries(unpack(readFileSync(file), passphrase))) {
    if (!['dashboard.db', 'master.key'].includes(name)) continue;
    writeFileSync(join(directory, name), data, { flag: 'wx', mode: 0o600 });
  }
}
