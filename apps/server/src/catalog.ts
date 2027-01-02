import type { Context, Hono } from 'hono';
import type { z } from 'zod';
import {
  appSchema, ciSchema, composeAppSchema, githubAppSchema, requirementSchema, componentSchema, configSchema, confirmSchema, deploySchema, availabilitySchema, connectSchema, serviceSchema, domainSchema, environmentSchema, environmentSlugSchema,
  blobgateAccessSchema, resourceKindSchema, resourceNameSchema, envPatchSchema, jobSchema, panelBackupSchema, projectSchema, registrySchema, registryAssignSchema, restartSchema,
} from '@deploy/contracts';
import {
  addComponent, githubAppSettings, replaceGitHubApp, listRequirements, meetRequirement, createComposeApp, getSharedEnv, importData, patchSharedEnv, deploymentLog, createApp, createProject, deleteApp, deleteDomain, deleteEnvironment, deleteJob, deleteProject, deploy,
  environmentState, getApp, getEnv, getProject, listApps, listDomains, listEnvironments, listJobs, listProjects, listReleases, patchEnv,
  createResource, listResources, removeResource, blobgateSummary, removeBlobgateAccess, saveBlobgateAccess, joinCommand, listNodes, removeNode, setNodeAvailability, connect, createService, deployPending, disconnect, inspectRepo, listConnections, overview, SERVICES, listWorkflows, setCiWorkflows, listRegistries, deleteRegistry, registryChoice, assignRegistry, requireRole, restartComponent, rollback, runNow, saveDomain, saveEnvironment, saveJob, serviceLogs, updateComponent,
  updateConfig, saveRegistry, auditLog, panelBackupSettings, restoreRun, savePanelBackup, startPanelBackup, type Deps, type User,
} from '@deploy/core';

type Api = Hono<{ Variables: { user: User } }>;
type Body = <T extends z.ZodType>(c: Context, schema: T) => Promise<z.output<T>>;

/** Everything behind authentication except the session and members. */
export function catalogRoutes(api: Api, deps: Deps, body: Body) {
  const environment = (value: string) => environmentSlugSchema.parse(value);

  api.get('/environments', (c) => c.json(listEnvironments(deps)));
  api.post('/environments', async (c) => c.json(saveEnvironment(deps, c.get('user'), await body(c, environmentSchema)), 201));
  api.put('/environments/:id', async (c) => c.json(saveEnvironment(deps, c.get('user'), await body(c, environmentSchema), c.req.param('id'))));
  api.delete('/environments/:id', async (c) => {
    await deleteEnvironment(deps, c.get('user'), c.req.param('id'), c.req.query('confirm'));
    return c.body(null, 204);
  });

  api.get('/nodes', async (c) => c.json(await listNodes(deps, c.get('user'))));
  api.post('/nodes/join', async (c) => c.json({ command: await joinCommand(deps, c.get('user')) }));
  api.put('/nodes/:id', async (c) => {
    const { availability } = await body(c, availabilitySchema);
    await setNodeAvailability(deps, c.get('user'), c.req.param('id'), availability);
    return c.body(null, 204);
  });
  api.delete('/nodes/:id', async (c) => {
    await removeNode(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/domains', (c) => c.json(listDomains(deps)));
  api.post('/domains', async (c) => c.json(saveDomain(deps, c.get('user'), await body(c, domainSchema)), 201));
  api.put('/domains/:id', async (c) => c.json(saveDomain(deps, c.get('user'), await body(c, domainSchema), c.req.param('id'))));
  api.delete('/domains/:id', (c) => {
    deleteDomain(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });

  api.get('/settings/github', (c) => c.json(githubAppSettings(deps, c.get('user'))));
  api.put('/settings/github', async (c) => {
    await replaceGitHubApp(deps, c.get('user'), await body(c, githubAppSchema));
    return c.body(null, 204);
  });
  api.get('/settings/registries', (c) => c.json(listRegistries(deps, c.get('user'))));
  api.post('/settings/registries', async (c) => c.json(await saveRegistry(deps, c.get('user'), await body(c, registrySchema)), 201));
  api.put('/settings/registries/:id', async (c) => c.json(await saveRegistry(deps, c.get('user'), await body(c, registrySchema), c.req.param('id'))));
  api.delete('/settings/registries/:id', (c) => {
    deleteRegistry(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  for (const [kind, base] of [['project', 'projects'], ['app', 'apps']] as const) {
    api.get(`/${base}/:id/registry`, (c) => c.json(registryChoice(deps, c.get('user'), kind, c.req.param('id'))));
    api.put(`/${base}/:id/registry`, async (c) => {
      const { registryId } = await body(c, registryAssignSchema);
      assignRegistry(deps, c.get('user'), kind, c.req.param('id'), registryId || undefined);
      return c.body(null, 204);
    });
  }

  api.get('/audit', (c) => c.json(auditLog(deps, c.get('user'))));
  api.get('/settings/panel-backup', (c) => c.json(panelBackupSettings(deps, c.get('user'))));
  api.put('/settings/panel-backup', async (c) => {
    savePanelBackup(deps, c.get('user'), await body(c, panelBackupSchema));
    return c.body(null, 204);
  });
  api.post('/settings/panel-backup/run', (c) => {
    startPanelBackup(deps, c.get('user'));
    return c.body(null, 202);
  });
  api.post('/jobs/:id/runs/:runId/restore', async (c) => {
    const { confirm } = await body(c, confirmSchema);
    restoreRun(deps, c.get('user'), c.req.param('id'), c.req.param('runId'), confirm);
    return c.body(null, 202);
  });

  api.get('/github/install', async (c) => {
    requireRole(c.get('user'), 'admin');
    const githubApp = deps.store.githubApp()!;
    return c.json({ url: await deps.github.installUrl(githubApp.appId, githubApp.privateKey) });
  });

  api.get('/github/repos', async (c) => {
    requireRole(c.get('user'), 'admin');
    const githubApp = deps.store.githubApp()!;
    return c.json(await deps.github.repos(githubApp.appId, githubApp.privateKey));
  });

  api.get('/projects', (c) => c.json(listProjects(deps, c.get('user'))));
  api.post('/projects', async (c) => c.json(createProject(deps, c.get('user'), await body(c, projectSchema)), 201));
  api.get('/projects/:id', (c) => c.json(getProject(deps, c.get('user'), c.req.param('id'))));
  api.delete('/projects/:id', (c) => {
    deleteProject(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.post('/projects/:id/apps', async (c) => c.json(createApp(deps, c.get('user'), c.req.param('id'), await body(c, appSchema)), 201));

  api.post('/projects/:id/compose-apps', async (c) => c.json(await createComposeApp(deps, c.get('user'), c.req.param('id'), await body(c, composeAppSchema)), 201));
  api.get('/apps/:id/:environment/env', (c) =>
    c.json(getSharedEnv(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.patch('/apps/:id/:environment/env', async (c) =>
    c.json(patchSharedEnv(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, envPatchSchema))));
  api.post('/apps/:id/:environment/import', async (c) =>
    c.json(await importData(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')),
      new Uint8Array(await c.req.arrayBuffer()), c.req.query('confirm'))));
  api.get('/catalog', (c) => c.json(Object.entries(SERVICES).map(([kind, t]) => ({ kind, label: t.label, versions: t.versions, imports: !!t.import }))));
  api.post('/projects/:id/services', async (c) => c.json(createService(deps, c.get('user'), c.req.param('id'), await body(c, serviceSchema)), 201));
  api.get('/overview/:environment', async (c) => c.json(await overview(deps, c.get('user'), environment(c.req.param('environment')))));
  api.post('/projects/:id/:environment/deploy-pending', async (c) =>
    c.json(await deployPending(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.get('/apps/:id/:environment/requirements', (c) =>
    c.json(listRequirements(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.post('/apps/:id/:environment/requirements/:service', async (c) => {
    const { account } = await body(c, requirementSchema);
    await meetRequirement(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), c.req.param('service'), account);
    return c.body(null, 204);
  });
  api.get('/apps/:id/:environment/connections', (c) =>
    c.json(listConnections(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.post('/connections', async (c) => c.json(await connect(deps, c.get('user'), await body(c, connectSchema)), 201));
  api.delete('/connections/:id', async (c) => {
    await disconnect(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.get('/apps/:id/:environment/blobgate', async (c) =>
    c.json(await blobgateSummary(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.put('/apps/:id/:environment/blobgate', async (c) => {
    await saveBlobgateAccess(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, blobgateAccessSchema));
    return c.body(null, 204);
  });
  api.delete('/apps/:id/:environment/blobgate', (c) => {
    removeBlobgateAccess(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')));
    return c.body(null, 204);
  });
  api.get('/resources', async (c) => c.json(await listResources(deps, c.get('user'))));
  api.post('/resources/:kind', async (c) => {
    await createResource(deps, c.get('user'), resourceKindSchema.parse(c.req.param('kind')), (await body(c, resourceNameSchema)).name);
    return c.body(null, 204);
  });
  api.delete('/resources/:kind/:id', async (c) => {
    await removeResource(deps, c.get('user'), resourceKindSchema.parse(c.req.param('kind')), c.req.param('id'), c.req.query('confirm'));
    return c.body(null, 204);
  });
  api.get('/github/inspect', async (c) => c.json(await inspectRepo(deps, c.get('user'), c.req.query('repo') ?? '')));

  api.get('/apps', (c) => c.json(listApps(deps, c.get('user'))));
  api.get('/apps/:id', (c) => c.json(getApp(deps, c.get('user'), c.req.param('id'))));
  api.delete('/apps/:id', async (c) => {
    await deleteApp(deps, c.get('user'), c.req.param('id'), c.req.query('confirm'));
    return c.body(null, 204);
  });
  api.post('/apps/:id/components', async (c) => {
    addComponent(deps, c.get('user'), c.req.param('id'), await body(c, componentSchema));
    return c.body(null, 201);
  });
  api.put('/components/:id', async (c) => {
    updateComponent(deps, c.get('user'), c.req.param('id'), await body(c, componentSchema));
    return c.body(null, 204);
  });

  api.get('/apps/:id/workflows', async (c) => c.json(await listWorkflows(deps, c.get('user'), c.req.param('id'))));
  api.put('/apps/:id/ci', async (c) => {
    const { workflows } = await body(c, ciSchema);
    setCiWorkflows(deps, c.get('user'), c.req.param('id'), workflows);
    return c.body(null, 204);
  });
  api.get('/apps/:id/releases', async (c) => c.json(await listReleases(deps, c.get('user'), c.req.param('id'))));
  api.get('/apps/:id/:environment/state', async (c) =>
    c.json(await environmentState(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.get('/apps/:id/:environment/logs/:componentId', async (c) =>
    c.json({ log: await serviceLogs(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), c.req.param('componentId'), { lines: Number(c.req.query('lines')), since: c.req.query('since') }) }));
  api.post('/apps/:id/:environment/deployments', async (c) => {
    const { id } = await deploy(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, deploySchema));
    return c.json({ id }, 202);
  });
  api.post('/apps/:id/:environment/restart', async (c) => {
    const { componentId, confirm } = await body(c, restartSchema);
    await restartComponent(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), componentId, confirm);
    return c.body(null, 204);
  });
  api.get('/deployments/:id/log', async (c) => c.json(await deploymentLog(deps, c.get('user'), c.req.param('id'))));
  api.post('/deployments/:id/rollback', async (c) => {
    const { confirm } = await body(c, confirmSchema);
    const { id } = await rollback(deps, c.get('user'), c.req.param('id'), confirm);
    return c.json({ id }, 202);
  });

  api.put('/components/:id/:environment/config', async (c) =>
    c.json(updateConfig(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, configSchema))));
  api.get('/components/:id/:environment/env', (c) =>
    c.json(getEnv(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.patch('/components/:id/:environment/env', async (c) =>
    c.json(patchEnv(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, envPatchSchema))));

  api.get('/components/:id/:environment/jobs', (c) =>
    c.json(listJobs(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')))));
  api.post('/components/:id/:environment/jobs', async (c) =>
    c.json(saveJob(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, jobSchema)), 201));
  api.put('/components/:id/:environment/jobs/:jobId', async (c) =>
    c.json(saveJob(deps, c.get('user'), c.req.param('id'), environment(c.req.param('environment')), await body(c, jobSchema), c.req.param('jobId'))));
  api.delete('/jobs/:id', (c) => {
    deleteJob(deps, c.get('user'), c.req.param('id'));
    return c.body(null, 204);
  });
  api.post('/jobs/:id/run', async (c) => {
    const { confirm } = await body(c, confirmSchema);
    runNow(deps, c.get('user'), c.req.param('id'), confirm);
    return c.body(null, 202);
  });
}
