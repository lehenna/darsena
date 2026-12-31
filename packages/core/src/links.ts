import { blobgateAccess, provisionSpace, removeSpaceUser } from './blobgate.ts';
import { canSee, requireApp, requireComponent, requireEnvironment, requireRole } from './access.ts';
import { registryAuth, refresh } from './deploy.ts';
import { DomainError, type Environment, type Link, type ServiceSpec, type User } from './domain.ts';
import type { Deps } from './ports.ts';
import { SERVICES, serviceKind, type Login } from './services.ts';

/** Cada servicio tiene su red: solo entran las apps conectadas a él. */
export const serviceNetwork = ({ tokens }: Deps, appId: string, environment: Environment) =>
  `darsena_s_${tokens.hash(appId).replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase()}_${environment}`;

function serviceInfo(deps: Deps, serviceAppId: string) {
  const app = deps.store.app(serviceAppId);
  const kind = app && serviceKind(app);
  if (!app || !kind) return undefined;
  const project = deps.store.project(app.projectId)!;
  return { app, kind, template: SERVICES[kind], component: deps.store.components(app.id)[0]!, alias: `${project.slug}-${app.slug}`, name: `${project.slug}/${app.slug}` };
}
export const serviceAlias = (deps: Deps, appId: string) => serviceInfo(deps, appId)?.alias;

const variables = (deps: Deps, componentId: string, environment: Environment) =>
  Object.fromEntries(deps.store.envVars(componentId, environment).map((v) => [v.key, v.value]));

/** Lo que las conexiones añaden a un componente al desplegarlo. */
export function connectionsFor(deps: Deps, componentId: string, environment: Environment) {
  const env: Record<string, string> = {};
  const networks = new Map<string, { name: string }>();
  for (const link of deps.store.links()) {
    if (link.componentId !== componentId || link.environment !== environment) continue;
    const service = serviceInfo(deps, link.serviceAppId);
    if (!service) continue;
    const login: Login = link.account ?? service.template.admin(variables(deps, service.component.id, environment));
    env[link.variable] = service.template.connection.url(service.alias, login);
    // Con Blobgate, la "base" de la cuenta es el espacio de la app y la clave, su token.
    if (service.kind === 'blobgate' && link.account) {
      env.BLOBGATE_APP = link.account.database;
      env.BLOBGATE_TOKEN = link.account.password;
    }
    const name = serviceNetwork(deps, service.app.id, environment);
    networks.set(name, { name });
  }
  return { env, networks: [...networks.values()] };
}

const accountName = (deps: Deps, parts: string[]) => {
  const full = parts.join('_').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return `${full.slice(0, 24)}_${deps.tokens.hash(full).replace(/[^a-z0-9]/gi, '').slice(0, 6).toLowerCase()}`;
};

export interface NewLink {
  componentId: string;
  environment: Environment;
  serviceAppId: string;
  variable?: string;
  /** "own": usuario y base propios de esta app. "admin": la cuenta principal (datos que ya existían). */
  account?: 'own' | 'admin';
  /** Solo con Blobgate: dónde guardar los archivos si hay varios buckets. */
  bucketId?: number;
}

export async function connect(deps: Deps, actor: User, input: NewLink) {
  requireRole(actor, 'admin');
  requireEnvironment(deps, input.environment);
  const { component, app } = requireComponent(deps, actor, input.componentId);
  const service = serviceInfo(deps, input.serviceAppId);
  if (!service) throw new DomainError('not_found', 'Ese servicio no existe.');
  if (service.app.id === app.id) throw new DomainError('invalid_config', 'Un servicio no se conecta consigo mismo.');
  if (!deps.store.envVars(service.component.id, input.environment).length) {
    throw new DomainError('invalid_config', `${service.name} no está creado en ese entorno.`);
  }
  const variable = input.variable || service.template.connection.variable;
  const links = deps.store.links();
  if (links.some((l) => l.componentId === component.id && l.environment === input.environment && l.variable === variable)) {
    throw new DomainError('conflict', `${variable} ya la usa otra conexión de este componente.`);
  }

  let account: Link['account'];
  const access = service.kind === 'blobgate' ? blobgateAccess(deps, service.app.id, input.environment) : undefined;
  if (access) {
    const project = deps.store.project(app.projectId)!;
    const slug = accountName(deps, [project.slug, app.slug, component.name, input.environment]).replaceAll('_', '-');
    account = { user: slug, database: slug, password: await provisionSpace(deps, access, slug, input.bucketId) };
  }
  if (input.account !== 'admin' && service.template.provision) {
    const [latest] = deps.store.deployments(service.app.id, input.environment, 1);
    const live = latest && (await refresh(deps, latest));
    if (live?.status !== 'succeeded') throw new DomainError('conflict', `Despliega primero ${service.name}: hay que crear en él el usuario de esta app.`);
    const spec: ServiceSpec = live.services[0]!;
    const project = deps.store.project(app.projectId)!;
    const same = links.find((l) => l.componentId === component.id && l.environment === input.environment && l.serviceAppId === service.app.id && l.account);
    const name = accountName(deps, [project.slug, app.slug, component.name]);
    account = same?.account ?? { user: name, database: name, password: deps.tokens.random() };
    const result = await deps.runner.command({
      image: spec.image, network: spec.network.name, auth: registryAuth(deps), command: service.template.provision,
      env: { ...spec.env, HOST: spec.network.alias, NEW_USER: account.user, NEW_DB: account.database, NEW_PASSWORD: account.password },
    });
    if (!result.ok) throw new DomainError('docker_error', `No se pudo crear el usuario: ${result.log.replaceAll(account.password, '***').slice(-300)}`);
  }

  const link: Link = { id: deps.tokens.id(), componentId: component.id, environment: input.environment, serviceAppId: service.app.id, variable, account };
  deps.store.saveLink(link);
  touch(deps, component.id, input.environment);
  deps.store.audit(deps.now().toISOString(), actor.id, 'service.connected', `${app.slug}/${component.name} → ${service.name}:${input.environment}`);
  return { variable };
}

/** Marca el componente como pendiente de desplegar. */
function touch({ store }: Deps, componentId: string, environment: Environment) {
  const config = store.config(componentId, environment);
  store.saveConfig(componentId, environment, { ...config, revision: config.revision + 1 });
}

/** El usuario y su base se quedan en el servicio: desconectar no borra datos. */
export async function disconnect(deps: Deps, actor: User, id: string) {
  requireRole(actor, 'admin');
  const link = deps.store.links().find((l) => l.id === id);
  if (!link) throw new DomainError('not_found', 'La conexión no existe.');
  requireComponent(deps, actor, link.componentId);
  const access = serviceInfo(deps, link.serviceAppId)?.kind === 'blobgate' ? blobgateAccess(deps, link.serviceAppId, link.environment) : undefined;
  // Otra conexión del mismo componente a este Blobgate usa el mismo usuario.
  const shared = deps.store.links().some((l) => l.id !== id && l.serviceAppId === link.serviceAppId
    && l.environment === link.environment && l.account?.user === link.account?.user);
  // Su token deja de valer; si Blobgate no responde, la conexión no se quita.
  if (access && link.account && !shared) await removeSpaceUser(deps, access, link.account.user);
  deps.store.deleteLink(id);
  touch(deps, link.componentId, link.environment);
  deps.store.audit(deps.now().toISOString(), actor.id, 'service.disconnected', link.variable);
}

/** Quién usa qué en un entorno. Nunca incluye contraseñas. */
export function describeLinks(deps: Deps, actor: User, environment: Environment) {
  return deps.store.links().flatMap((link) => {
    const component = link.environment === environment ? deps.store.component(link.componentId) : undefined;
    const app = component && deps.store.app(component.appId);
    const service = serviceInfo(deps, link.serviceAppId);
    if (!component || !app || !service || (!canSee(deps, actor, app.id) && !canSee(deps, actor, service.app.id))) return [];
    return [{
      id: link.id, variable: link.variable, own: !!link.account, componentId: component.id, component: component.name,
      appId: app.id, app: `${deps.store.project(app.projectId)!.slug}/${app.slug}`,
      serviceAppId: service.app.id, service: service.name, kind: service.kind,
    }];
  });
}

export function listConnections(deps: Deps, actor: User, appId: string, environment: Environment) {
  requireApp(deps, actor, appId);
  requireEnvironment(deps, environment);
  const all = describeLinks(deps, actor, environment);
  const services = deps.store.projects().flatMap((p) => deps.store.apps(p.id)).flatMap((a) => {
    const service = serviceInfo(deps, a.id);
    if (!service || a.id === appId || !deps.store.envVars(service.component.id, environment).length) return [];
    return [{ appId: a.id, name: service.name, kind: service.kind, label: service.template.label, variable: service.template.connection.variable, ownAccount: !!service.template.provision }];
  });
  return { uses: all.filter((l) => l.appId === appId), usedBy: all.filter((l) => l.serviceAppId === appId), available: services };
}
