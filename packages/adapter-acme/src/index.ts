import acme from 'acme-client';
import type { CertificateIssuer } from '@deploy/core';
import { cloudflareZone } from './cloudflare.ts';

export interface AcmeOptions { directory?: string; cloudflare?: string }

export function acmeIssuer({ directory = acme.directory.letsencrypt.production, cloudflare }: AcmeOptions = {}): CertificateIssuer {
  return {
    async issue(names, token, accountKey) {
      const zone = cloudflareZone(token, cloudflare);
      const key = accountKey ?? (await acme.crypto.createPrivateKey()).toString();
      const client = new acme.Client({ directoryUrl: directory, accountKey: key });
      const [privateKey, csr] = await acme.crypto.createCsr({ altNames: names });
      const records = new Map<string, () => Promise<void>>();
      const certificate = await client.auto({
        csr,
        termsOfServiceAgreed: true,
        challengePriority: ['dns-01'],
        async challengeCreateFn(authorization, challenge, value) {
          records.set(challenge.url, await zone.addText(`_acme-challenge.${authorization.identifier.value}`, value));
        },
        async challengeRemoveFn(_authorization, challenge) {
          await records.get(challenge.url)?.();
        },
      });
      return { certificate: certificate.toString(), privateKey: privateKey.toString(), accountKey: key };
    },
  };
}
