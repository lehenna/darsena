import { mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inspectCertificate } from '@deploy/adapter-crypto';
import type { Certificates } from '@deploy/core';

/** Escribe los certificados propios en la carpeta que Traefik vigila. */
export function certificateFiles(directory: string, mountedAs: string): Certificates {
  const write = (file: string, content: string) => {
    const temporary = join(directory, `.${file}.tmp`);
    writeFileSync(temporary, content, { mode: 0o600 });
    renameSync(temporary, join(directory, file));
  };
  return {
    inspect: inspectCertificate,
    publish(certificates) {
      mkdirSync(directory, { recursive: true });
      const keep = new Set(['certificates.yml']);
      const entries = certificates.map(({ name, certificate, privateKey }) => {
        write(`${name}.crt`, certificate);
        write(`${name}.key`, privateKey);
        keep.add(`${name}.crt`).add(`${name}.key`);
        return { certFile: `${mountedAs}/${name}.crt`, keyFile: `${mountedAs}/${name}.key` };
      });
      // JSON es YAML válido.
      write('certificates.yml', JSON.stringify({ tls: { certificates: entries } }));
      for (const file of readdirSync(directory)) if (!keep.has(file)) rmSync(join(directory, file), { force: true });
    },
  };
}
