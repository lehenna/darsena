import { createPrivateKey, X509Certificate } from 'node:crypto';
import { DomainError } from '@deploy/core';
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Tokens } from '@deploy/core';

const VERSION = 1;

export interface SecretBox {
  seal(plain: string, context: string): Uint8Array;
  open(sealed: Uint8Array, context: string): string;
}

/** AES-256-GCM. Formato: versión(1) | iv(12) | tag(16) | cifrado. El contexto va como AAD. */
export function secretBox(key: Buffer): SecretBox {
  if (key.length !== 32) throw new Error('La clave maestra debe tener exactamente 32 bytes.');
  return {
    seal(plain, context) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(Buffer.from(context));
      const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), data]);
    },
    open(sealed, context) {
      const buffer = Buffer.from(sealed);
      if (buffer[0] !== VERSION) throw new Error('Versión de cifrado desconocida.');
      const decipher = createDecipheriv('aes-256-gcm', key, buffer.subarray(1, 13), { authTagLength: 16 });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(buffer.subarray(13, 29));
      return Buffer.concat([decipher.update(buffer.subarray(29)), decipher.final()]).toString('utf8');
    },
  };
}

export const tokens: Tokens = {
  random: () => randomBytes(32).toString('base64url'),
  id: () => randomUUID(),
  hash: (token) => createHash('sha256').update(token).digest('base64url'),
  equals(a, b) {
    const left = Buffer.from(a);
    const right = Buffer.from(b);
    return left.length === right.length && timingSafeEqual(left, right);
  },
};

/** Lee un certificado PEM (con su cadena) y comprueba que la clave sea la suya. */
export function inspectCertificate(certificate: string, privateKey: string, now: Date) {
  let cert;
  let key;
  try {
    cert = new X509Certificate(certificate);
    key = createPrivateKey(privateKey);
  } catch {
    throw new DomainError('invalid_config', 'El certificado o la clave no son PEM válidos (la clave no puede llevar contraseña).');
  }
  if (!cert.checkPrivateKey(key)) throw new DomainError('invalid_config', 'La clave no corresponde a ese certificado.');
  const expiresAt = new Date(cert.validTo);
  if (expiresAt <= now) throw new DomainError('invalid_config', 'El certificado está caducado.');
  const names = [...(cert.subjectAltName ?? '').matchAll(/DNS:([^,\s]+)/g)].map((m) => m[1]!.toLowerCase());
  return { names, expiresAt: expiresAt.toISOString() };
}
