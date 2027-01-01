import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { acmeIssuer } from '@deploy/adapter-acme';
import { composeReader } from '@deploy/adapter-compose';
import { secretBox, tokens } from '@deploy/adapter-crypto';
import { sqliteStore } from '@deploy/adapter-db';
import { dockerCliBuilder, dockerOrchestrator, dockerResources, dockerRunner } from '@deploy/adapter-docker';
import { ghcrRegistry, githubGateway } from '@deploy/adapter-github';
import type { Deps } from '@deploy/core';
import { blobgateGateway } from './blobgate.ts';
import { certificateFiles } from './certificates.ts';
import { panelSnapshot } from './backup.ts';
import type { Config } from './config.ts';

export function compose(config: Config) {
  mkdirSync(dirname(config.databasePath), { recursive: true });
  const store = sqliteStore(config.databasePath, secretBox(config.masterKey));
  const deps: Deps = { compose: composeReader(), resources: dockerResources(config.docker), blobgate: blobgateGateway(), certificates: certificateFiles(config.certsDir, '/certs'), issuer: acmeIssuer(), store, tokens, github: githubGateway(config.github), registry: ghcrRegistry(config.registryUrl), docker: dockerOrchestrator(config.docker), builder: dockerCliBuilder(config.dockerCli, config.buildLimits), runner: dockerRunner(config.docker, config.helperImage), panelSnapshot: (passphrase) => panelSnapshot(store, config.databasePath, config.masterKey, passphrase), now: () => new Date() };
  return deps;
}
