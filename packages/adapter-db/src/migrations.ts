/** Since the first release, entries are only added at the end. */
export const migrations: string[] = [
  `
  CREATE TABLE instance (id INTEGER PRIMARY KEY CHECK (id = 1), initialized_at TEXT NOT NULL);
  CREATE TABLE github_app (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    org TEXT NOT NULL,
    app_id INTEGER NOT NULL,
    client_id TEXT NOT NULL,
    client_secret_enc BLOB NOT NULL,
    private_key_enc BLOB NOT NULL,
    webhook_secret_enc BLOB,
    registry_user TEXT,
    registry_token_enc BLOB
  );
  CREATE TABLE bootstrap_token (id INTEGER PRIMARY KEY CHECK (id = 1), token_hash TEXT NOT NULL);
  CREATE TABLE users (
    id TEXT PRIMARY KEY,
    github_id INTEGER NOT NULL UNIQUE,
    login TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('super_admin','admin','deployer','viewer')),
    active INTEGER NOT NULL DEFAULT 1,
    added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL
  );
  CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id TEXT, action TEXT NOT NULL, target TEXT NOT NULL);

  CREATE TABLE environments (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    requires_confirm INTEGER NOT NULL,
    deploy_role TEXT NOT NULL CHECK (deploy_role IN ('deployer','admin'))
  );
  INSERT INTO environments VALUES ('env-quality', 'quality', 'Quality', 0, 'deployer'), ('env-prod', 'prod', 'Production', 1, 'deployer');
  CREATE TABLE domains (id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, environments TEXT NOT NULL, tls TEXT NOT NULL CHECK (tls IN ('http','dns')));

  CREATE TABLE projects (id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL);
  CREATE TABLE apps (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id),
    slug TEXT NOT NULL,
    repo TEXT NOT NULL,
    UNIQUE (project_id, slug)
  );
  CREATE TABLE app_grants (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, app_id)
  );
  CREATE TABLE components (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    spec TEXT NOT NULL,
    UNIQUE (app_id, name)
  );
  CREATE TABLE component_config (
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    environment TEXT NOT NULL REFERENCES environments(slug) ON DELETE CASCADE,
    domain TEXT UNIQUE,
    replicas INTEGER NOT NULL,
    revision INTEGER NOT NULL,
    tailnet_only INTEGER NOT NULL,
    PRIMARY KEY (component_id, environment)
  );
  CREATE TABLE env_vars (
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    environment TEXT NOT NULL REFERENCES environments(slug) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_enc BLOB NOT NULL,
    is_secret INTEGER NOT NULL,
    is_build INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (component_id, environment, key)
  );
  CREATE TABLE deployments (
    id TEXT PRIMARY KEY,
    app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    environment TEXT NOT NULL REFERENCES environments(slug) ON DELETE CASCADE,
    release_tag TEXT NOT NULL,
    spec_enc BLOB NOT NULL,
    env_revisions TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('building','running','succeeded','failed','rolled_back')),
    message TEXT,
    rollback_of TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    finished_at TEXT,
    log TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX deployments_env ON deployments (app_id, environment, created_at);
  CREATE TABLE jobs (
    id TEXT PRIMARY KEY,
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    environment TEXT NOT NULL REFERENCES environments(slug) ON DELETE CASCADE,
    name TEXT NOT NULL,
    schedule TEXT NOT NULL,
    task_enc BLOB NOT NULL,
    enabled INTEGER NOT NULL,
    next_run_at TEXT NOT NULL
  );
  CREATE TABLE job_runs (
    id TEXT PRIMARY KEY,
    job_id TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('running','succeeded','failed')),
    started_at TEXT NOT NULL,
    finished_at TEXT,
    log TEXT NOT NULL,
    object_path TEXT,
    bytes INTEGER,
    expires_at TEXT,
    deleted_at TEXT
  );
  CREATE INDEX job_runs_job ON job_runs (job_id, started_at);
  `,
  `
  ALTER TABLE users ADD COLUMN name TEXT;
  ALTER TABLE users ADD COLUMN avatar_url TEXT;
  `,
  `
  ALTER TABLE component_config ADD COLUMN aliases TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE component_config ADD COLUMN volume_name TEXT;
  ALTER TABLE environments ADD COLUMN require_checks INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE settings (key TEXT PRIMARY KEY, value_enc BLOB NOT NULL);
  `,
  `
  CREATE TABLE domains_new (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, environments TEXT NOT NULL,
    tls TEXT NOT NULL CHECK (tls IN ('http','custom')), custom_enc BLOB
  );
  INSERT INTO domains_new SELECT id, name, environments, 'http', NULL FROM domains;
  DROP TABLE domains;
  ALTER TABLE domains_new RENAME TO domains;
  `,
  `
  ALTER TABLE component_config ADD COLUMN node TEXT;
  ALTER TABLE component_config ADD COLUMN failover INTEGER NOT NULL DEFAULT 1;
  `,
  `
  CREATE TABLE links (
    id TEXT PRIMARY KEY, component_id TEXT NOT NULL, environment TEXT NOT NULL,
    service_app_id TEXT NOT NULL, variable TEXT NOT NULL, account_enc BLOB,
    UNIQUE (component_id, environment, variable)
  );
  `,
  `
  CREATE TABLE api_tokens (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('read','deploy','full')), token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL, expires_at TEXT, last_used_at TEXT
  );
  `,
  `
  ALTER TABLE apps ADD COLUMN compose_file TEXT;
  CREATE TABLE shared_vars (
    app_id TEXT NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
    environment TEXT NOT NULL REFERENCES environments(slug) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value_enc BLOB NOT NULL,
    is_secret INTEGER NOT NULL,
    is_build INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (app_id, environment, key)
  );
  `,
  `
  CREATE TABLE domains_new (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, environments TEXT NOT NULL,
    tls TEXT NOT NULL CHECK (tls IN ('http','custom','dns')), custom_enc BLOB, dns_enc BLOB
  );
  INSERT INTO domains_new SELECT id, name, environments, tls, custom_enc, NULL FROM domains;
  DROP TABLE domains;
  ALTER TABLE domains_new RENAME TO domains;
  `,
  `
  CREATE TABLE registry_tokens (
    id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, user TEXT NOT NULL, token_enc BLOB NOT NULL, is_default INTEGER NOT NULL
  );
  ALTER TABLE projects ADD COLUMN registry_id TEXT REFERENCES registry_tokens(id) ON DELETE SET NULL;
  ALTER TABLE apps ADD COLUMN registry_id TEXT REFERENCES registry_tokens(id) ON DELETE SET NULL;
  `,
  `
  ALTER TABLE apps ADD COLUMN ci_workflows TEXT NOT NULL DEFAULT '[]';
  `,
];
