import type { Message } from './message.ts';
import type {
  ApiToken, BlobgateAccess,
  App, Component, ComponentConfig, Deployment, Domain, Environment, EnvironmentDef, EnvVar, GitHubApp, GitHubIdentity, Job,
  JobRun, AuditEntry, Link, ClusterNode, CertificateInfo, PanelBackup, LocalImage, Project, RegistryAuth, Release, Repo, CertificatePair, RegistryToken, ServiceSpec, ServiceStatus, User, Workflow,
} from './domain.ts';

export interface CatalogStore {
  environments(): EnvironmentDef[];
  saveEnvironment(environment: EnvironmentDef): void;
  deleteEnvironment(id: string): void;

  grants(userId: string): string[];
  setGrants(userId: string, appIds: string[]): void;

  projects(): Project[];
  project(id: string): Project | undefined;
  insertProject(project: Project): void;
  deleteProject(id: string): void;

  apps(projectId: string): App[];
  app(id: string): App | undefined;
  insertApp(app: App): void;
  setCiWorkflows(appId: string, workflows: string[]): void;
  deleteApp(id: string): void;

  components(appId: string): Component[];
  component(id: string): Component | undefined;
  insertComponent(component: Component): void;
  updateComponent(component: Component): void;

  config(componentId: string, environment: Environment): ComponentConfig;
  saveConfig(componentId: string, environment: Environment, config: ComponentConfig): void;
  domainOwner(domain: string): { componentId: string; environment: Environment } | undefined;

  envVars(componentId: string, environment: Environment): EnvVar[];
  putEnvVar(componentId: string, environment: Environment, variable: EnvVar): void;
  deleteEnvVar(componentId: string, environment: Environment, key: string): void;

  /** Variables every component of the app receives. */
  sharedVars(appId: string, environment: Environment): EnvVar[];
  putSharedVar(appId: string, environment: Environment, variable: EnvVar): void;
  deleteSharedVar(appId: string, environment: Environment, key: string): void;

  domains(): Domain[];
  saveDomain(domain: Domain): void;
  deleteDomain(id: string): void;
  configuredHosts(): { host: string; environment: Environment }[];

  deployments(appId: string, environment: Environment, limit: number): Deployment[];
  deployment(id: string): Deployment | undefined;
  insertDeployment(deployment: Deployment): void;
  saveDeployment(deployment: Deployment): void;
  deploymentLog(id: string): string;
  setDeploymentLog(id: string, log: string): void;

  jobs(filter?: { componentId: string; environment: Environment }): Job[];
  job(id: string): Job | undefined;
  saveJob(job: Job): void;
  deleteJob(id: string): void;
  jobRuns(jobId: string, limit: number): JobRun[];
  saveJobRun(run: JobRun): void;
  expiredRuns(now: string): JobRun[];

  links(): Link[];
  saveLink(link: Link): void;
  deleteLink(id: string): void;

  /** What was left half done if the panel restarted. */
  failInterrupted(at: string): void;
}

export interface Orchestrator {
  ensureNetwork(name: string): Promise<void>;
  apply(spec: ServiceSpec, auth?: RegistryAuth): Promise<void>;
  /** Whether the volume exists and which services with replicas mount it. */
  volume(name: string, node?: string): Promise<{ exists: boolean; users: string[] }>;
  nodes(): Promise<ClusterNode[]>;
  setAvailability(id: string, availability: 'active' | 'drain'): Promise<void>;
  removeNode(id: string): Promise<void>;
  joinToken(): Promise<{ token: string; address: string }>;
  /** Pins the service to that server, or frees it. Does nothing if already so. */
  place(name: string, node?: string): Promise<void>;
  /** Deletes the unused images of those repositories on the other servers. */
  sweep(repositories: string[]): Promise<void>;
  /** "current" and "failures" count the tasks of that revision; failures and updates, only from "since" on. */
  status(name: string, revision: string, since: string): Promise<ServiceStatus>;
  restart(name: string): Promise<void>;
  /** The last "lines" lines, or those written since "since" (ISO). */
  logs(name: string, range: { lines?: number; since?: string }): Promise<string>;
  /** Stops the services the panel created with that label. Volumes are kept. */
  removeServices(label: { app: string } | { environment: string }): Promise<void>;
  images(): Promise<LocalImage[]>;
  /** Image references used by any running service or container. */
  usedImages(): Promise<string[]>;
  removeImage(id: string): Promise<boolean>;
  pruneContainers(finishedBefore: Date): Promise<number>;
}

export interface Registry {
  /** Digest of `image:tag`, or undefined if it is not published. */
  digest(image: string, tag: string, auth?: RegistryAuth): Promise<string | undefined>;
  /** Whether the registry accepts those credentials. */
  check(auth: RegistryAuth): Promise<boolean>;
}

export interface BuildRequest {
  image: string;
  tag: string;
  repo: string;
  ref: string;
  gitToken: string;
  dockerfile: string;
  context: string;
  args: Record<string, string>;
  /** Mounted only while a step runs: they are not written in the image. */
  secrets?: Record<string, string>;
  target?: string;
  /** Images whose registry cache may save work. */
  cacheFrom: string[];
  auth: RegistryAuth;
  onLog: (text: string) => void;
}
export interface Builder {
  /** Builds and publishes without leaving an image or cache on the server; the cache goes to the registry. */
  build(request: BuildRequest): Promise<void>;
}

export interface TaskRequest {
  image: string;
  env: Record<string, string>;
  network: string;
  /** Further networks, e.g. those of connected services. */
  networks?: string[];
  command: string;
  auth?: RegistryAuth;
}
/** Where the copy to load comes from: a URL that needs a token, or the file itself. */
export type RestoreSource = { download: { url: string; token: string } } | { file: Uint8Array };
export interface TaskResult { ok: boolean; log: string }
/** Single-use containers; nothing remains when they finish. */
export interface Runner {
  command(request: TaskRequest): Promise<TaskResult>;
  backup(request: TaskRequest & { upload: { url: string; token: string } }): Promise<TaskResult & { bytes?: number }>;
  restore(request: TaskRequest & RestoreSource): Promise<TaskResult>;
  upload(url: string, token: string, data: Uint8Array): Promise<TaskResult>;
  http(request: { method: string; url: string }): Promise<TaskResult>;
  removeObject(url: string, token: string): Promise<TaskResult>;
}

export interface Store extends CatalogStore {
  /** Everything `work` does is committed together or not at all. */
  transaction<T>(work: () => T): T;
  isInitialized(): boolean;
  saveInstallation(app: GitHubApp): void;
  /** Swaps the configured GitHub App; the registry account stays. */
  replaceGitHubApp(app: GitHubApp): void;
  githubApp(): GitHubApp | undefined;
  registryTokens(): RegistryToken[];
  saveRegistryToken(token: RegistryToken): void;
  deleteRegistryToken(id: string): void;
  /** The token chosen for a project or an app, if any. */
  assignedRegistry(kind: 'project' | 'app', id: string): string | undefined;
  assignRegistry(kind: 'project' | 'app', id: string, registryId: string | undefined): void;
  reset(): void;

  bootstrapHash(): string | undefined;
  setBootstrapHash(hash: string | undefined): void;

  countUsers(): number;
  users(): User[];
  userById(id: string): User | undefined;
  userByGithubId(githubId: number): User | undefined;
  insertUser(user: User, addedBy?: string): void;
  updateUser(user: User): void;
  deleteUser(id: string): void;

  insertSession(tokenHash: string, userId: string, expiresAt: string): void;
  sessionUser(tokenHash: string, now: string): User | undefined;
  deleteSession(tokenHash: string): void;
  deleteUserSessions(userId: string): void;

  insertApiToken(token: ApiToken, tokenHash: string): void;
  apiTokens(userId: string): ApiToken[];
  apiTokenByHash(tokenHash: string): ApiToken | undefined;
  touchApiToken(id: string, at: string): void;
  deleteApiToken(id: string): void;

  audit(at: string, userId: string | undefined, action: string, target: string): void;
  auditLog(limit: number): AuditEntry[];

  /** Loose values stored encrypted; undefined deletes them. */
  secretSetting(key: string): string | undefined;
  saveSecretSetting(key: string, value: string | undefined): void;

  panelBackup(): PanelBackup | undefined;
  savePanelBackup(backup: PanelBackup): void;
}

export interface Tokens {
  random(): string;
  id(): string;
  hash(token: string): string;
  equals(a: string, b: string): boolean;
}

export interface GitHubGateway {
  /** Checks the App ID and private key against GitHub. */
  describeApp(appId: number, privateKey: string): Promise<{ owner: string; clientId: string }>;
  /** Whether GitHub accepts that client secret; without it nobody could sign in. */
  checkSecret(clientId: string, clientSecret: string): Promise<boolean>;
  authorizeUrl(input: { clientId: string; redirectUri: string; state: string; challenge: string }): string;
  identify(input: { clientId: string; clientSecret: string; code: string; verifier: string; redirectUri: string }): Promise<GitHubIdentity>;
  userByLogin(login: string): Promise<GitHubIdentity | undefined>;
  /** Where a person installs the App on an account, or changes which repositories it reaches. */
  installUrl(appId: number, privateKey: string): Promise<string>;
  /** Repositories of every account where the App is installed. */
  repos(appId: number, privateKey: string): Promise<Repo[]>;
  releases(appId: number, privateKey: string, repo: string): Promise<Release[]>;
  /** Text of a file on that ref (the main branch by default), or nothing if it is not there. */
  file(appId: number, privateKey: string, repo: string, path: string, ref?: string): Promise<string | undefined>;
  commitOf(appId: number, privateKey: string, repo: string, ref: string): Promise<string>;
  /** Temporary token to read the repository. */
  cloneToken(appId: number, privateKey: string, repo: string): Promise<string>;
  /** Active workflows of the repository. */
  workflows(appId: number, privateKey: string, repo: string): Promise<Workflow[]>;
  /** State of a commit's CI: the chosen workflow files, or every check when none is chosen. */
  checks(appId: number, privateKey: string, repo: string, sha: string, workflows: string[]): Promise<{ ok: boolean; detail: Message }>;
}

export interface Certificates {
  /** Throws invalid_config if they are not valid PEM, do not match or the certificate expired. */
  inspect(certificate: string, privateKey: string, now: Date): CertificateInfo;
  /** Leaves on disk, for the proxy, exactly these certificates. */
  publish(certificates: { name: string; certificate: string; privateKey: string }[]): void;
}

export interface CertificateIssuer {
  /** One certificate for those names, proving control of the zone with that DNS provider token. */
  issue(names: string[], token: string, accountKey?: string): Promise<CertificatePair & { accountKey: string }>;
}

export interface BlobgateGateway {
  /** Throws blobgate_error if it does not answer or rejects the request. "path" starts after /api. */
  call<T = unknown>(access: BlobgateAccess, method: string, path: string, body?: object): Promise<T>;
}

/** Docker volumes and networks, with who uses them. */
export interface ComposeComponent {
  component: Omit<Component, 'id' | 'appId'>;
  replicas: number;
  /** Files of the repository to mount, with their path relative to its root. */
  files: { path: string; source: string }[]; ignored: string[];
}

export interface Resources {
  volumes(): Promise<{ name: string; users: string[] }[]>;
  createVolume(name: string): Promise<void>;
  /** false if Docker does not allow it because it is in use. */
  removeVolume(name: string): Promise<boolean>;
  networks(): Promise<{ id: string; name: string; users: string[] }[]>;
  createNetwork(name: string): Promise<void>;
  removeNetwork(id: string): Promise<boolean>;
}

export interface Deps {
  /** Reads a compose file of a repository. Throws invalid_config if it cannot be used. */
  compose: (text: string, repo: string, path: string) => ComposeComponent[];
  resources: Resources;
  blobgate: BlobgateGateway;
  certificates: Certificates;
  issuer: CertificateIssuer;
  store: Store;
  tokens: Tokens;
  github: GitHubGateway;
  registry: Registry;
  docker: Orchestrator;
  builder: Builder;
  runner: Runner;
  /** Database and master key, encrypted with the passphrase. */
  panelSnapshot: (passphrase: string) => Uint8Array;
  now: () => Date;
}
