import { DatabaseSync, type SQLOutputValue } from 'node:sqlite';
import type { ApiScope, ApiToken, Role, Store, User } from '@deploy/core';
import { catalogStore, type Box } from './catalog.ts';
import { migrations } from './migrations.ts';

type Row = Record<string, SQLOutputValue>;

const toUser = (row: Row): User => ({
  id: String(row.id),
  githubId: Number(row.github_id),
  login: String(row.login),
  name: row.name === null ? undefined : String(row.name),
  avatarUrl: row.avatar_url === null ? undefined : String(row.avatar_url),
  role: String(row.role) as Role,
  active: row.active === 1,
  createdAt: String(row.created_at),
});

const toApiToken = (row: Row): ApiToken => ({
  id: String(row.id),
  userId: String(row.user_id),
  name: String(row.name),
  scope: String(row.scope) as ApiScope,
  createdAt: String(row.created_at),
  expiresAt: row.expires_at === null ? undefined : String(row.expires_at),
  lastUsedAt: row.last_used_at === null ? undefined : String(row.last_used_at),
});

export function sqliteStore(path: string, box: Box): Store & { close(): void; snapshot(to: string): void } {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');

  const transaction = <T>(work: () => T): T => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
  for (let next = version; next < migrations.length; next++) {
    transaction(() => db.exec(`${migrations[next]} PRAGMA user_version = ${next + 1};`));
  }

  const one = (sql: string, ...args: (string | number)[]) => db.prepare(sql).get(...args);
  const run = (sql: string, ...args: (string | number | null | Uint8Array)[]) => void db.prepare(sql).run(...args);
  const owners = { project: 'projects', app: 'apps' } as const;
  const sealToken = (id: string, token: string) => box.seal(token, `registry_tokens:${id}`);
  const user = (sql: string, ...args: (string | number)[]) => {
    const row = one(sql, ...args);
    return row && toUser(row);
  };
  const context = (column: string) => `github_app:${column}:1`;
  const seal = (column: string, value: string | undefined) => (value ? box.seal(value, context(column)) : null);
  const open = (row: Row, column: string) => (row[column] ? box.open(row[column] as Uint8Array, context(column)) : undefined);

  /** The single account of earlier versions, and of the setup wizard, becomes the default token. */
  const adoptRegistry = () => {
    const row = one('SELECT registry_user, registry_token_enc FROM github_app WHERE registry_token_enc IS NOT NULL');
    if (!row?.registry_user) return;
    const id = 'first';
    run('INSERT OR REPLACE INTO registry_tokens VALUES (?, ?, ?, ?, 1)',
      id, String(row.registry_user), String(row.registry_user), sealToken(id, open(row, 'registry_token_enc')!));
    run('UPDATE github_app SET registry_user = NULL, registry_token_enc = NULL');
  };
  transaction(adoptRegistry);

  return {
    ...catalogStore(db, box),
    transaction,
    close: () => db.close(),
    // A consistent copy even while writes are in progress.
    snapshot: (to) => run('VACUUM INTO ?', to),
    auditLog: (limit) => db.prepare('SELECT a.*, u.login FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT ?').all(limit)
      .map((r) => ({ at: String(r.at), login: r.login === null ? undefined : String(r.login), action: String(r.action), target: String(r.target) })),
    secretSetting(key) {
      const row = one('SELECT value_enc FROM settings WHERE key = ?', key);
      return row && box.open(row.value_enc as Uint8Array, `settings:${key}`);
    },
    saveSecretSetting(key, value) {
      if (value === undefined) return run('DELETE FROM settings WHERE key = ?', key);
      run('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value_enc = excluded.value_enc', key, box.seal(value, `settings:${key}`));
    },
    panelBackup() {
      const row = one("SELECT value_enc FROM settings WHERE key = 'panel_backup'");
      return row && JSON.parse(box.open(row.value_enc as Uint8Array, 'settings:panel_backup'));
    },
    savePanelBackup: (backup) => run(
      "INSERT INTO settings VALUES ('panel_backup', ?) ON CONFLICT (key) DO UPDATE SET value_enc = excluded.value_enc",
      box.seal(JSON.stringify(backup), 'settings:panel_backup'),
    ),
    isInitialized: () => Boolean(one('SELECT 1 FROM instance')),
    saveInstallation(app) {
      run(
        'INSERT INTO github_app VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?)',
        app.org, app.appId, app.clientId,
        seal('client_secret_enc', app.clientSecret),
        seal('private_key_enc', app.privateKey),
        seal('webhook_secret_enc', app.webhookSecret),
        app.registryUser ?? null,
        seal('registry_token_enc', app.registryToken),
      );
      run('INSERT INTO instance VALUES (1, ?)', new Date().toISOString());
      adoptRegistry();
    },
    replaceGitHubApp(app) {
      run(
        'UPDATE github_app SET org = ?, app_id = ?, client_id = ?, client_secret_enc = ?, private_key_enc = ?, webhook_secret_enc = ?',
        app.org, app.appId, app.clientId,
        seal('client_secret_enc', app.clientSecret),
        seal('private_key_enc', app.privateKey),
        seal('webhook_secret_enc', app.webhookSecret),
      );
    },
    githubApp() {
      const row = one('SELECT * FROM github_app');
      return row && {
        org: String(row.org),
        appId: Number(row.app_id),
        clientId: String(row.client_id),
        clientSecret: open(row, 'client_secret_enc')!,
        privateKey: open(row, 'private_key_enc')!,
        webhookSecret: open(row, 'webhook_secret_enc'),
        registryUser: row.registry_user ? String(row.registry_user) : undefined,
        registryToken: open(row, 'registry_token_enc'),
      };
    },
    registryTokens: () => db.prepare('SELECT * FROM registry_tokens ORDER BY name').all().map((r) => ({
      id: String(r.id), name: String(r.name), user: String(r.user), isDefault: r.is_default === 1,
      token: box.open(r.token_enc as Uint8Array, `registry_tokens:${r.id}`),
    })),
    saveRegistryToken: (t) => run(
      `INSERT INTO registry_tokens VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET
        name = excluded.name, user = excluded.user, token_enc = excluded.token_enc, is_default = excluded.is_default`,
      t.id, t.name, t.user, sealToken(t.id, t.token), Number(t.isDefault),
    ),
    deleteRegistryToken: (id) => run('DELETE FROM registry_tokens WHERE id = ?', id),
    assignedRegistry(kind, id) {
      const row = one(`SELECT registry_id FROM ${owners[kind]} WHERE id = ?`, id);
      return row?.registry_id ? String(row.registry_id) : undefined;
    },
    assignRegistry: (kind, id, registryId) => run(`UPDATE ${owners[kind]} SET registry_id = ? WHERE id = ?`, registryId ?? null, id),
    reset: () => transaction(() => db.exec('DELETE FROM sessions; DELETE FROM users; DELETE FROM github_app; DELETE FROM registry_tokens; DELETE FROM instance; DELETE FROM bootstrap_token;')),

    bootstrapHash: () => one('SELECT token_hash FROM bootstrap_token')?.token_hash as string | undefined,
    setBootstrapHash(hash) {
      run('DELETE FROM bootstrap_token');
      if (hash) run('INSERT INTO bootstrap_token VALUES (1, ?)', hash);
    },

    countUsers: () => Number(one('SELECT count(*) AS n FROM users')!.n),
    users: () => db.prepare('SELECT * FROM users ORDER BY created_at, login').all().map(toUser),
    userById: (id) => user('SELECT * FROM users WHERE id = ?', id),
    userByGithubId: (githubId) => user('SELECT * FROM users WHERE github_id = ?', githubId),
    insertUser: (u, addedBy) => run(
      'INSERT INTO users (id, github_id, login, role, active, added_by, created_at, name, avatar_url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      u.id, u.githubId, u.login, u.role, Number(u.active), addedBy ?? null, u.createdAt, u.name ?? null, u.avatarUrl ?? null,
    ),
    updateUser: (u) => run('UPDATE users SET login = ?, name = ?, avatar_url = ?, role = ?, active = ? WHERE id = ?', u.login, u.name ?? null, u.avatarUrl ?? null, u.role, Number(u.active), u.id),
    deleteUser: (id) => run('DELETE FROM users WHERE id = ?', id),

    insertSession: (hash, userId, expiresAt) => run('INSERT INTO sessions VALUES (?, ?, ?)', hash, userId, expiresAt),
    sessionUser: (hash, now) => user('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', hash, now),
    deleteSession: (hash) => run('DELETE FROM sessions WHERE token_hash = ?', hash),
    deleteUserSessions: (userId) => run('DELETE FROM sessions WHERE user_id = ?', userId),

    insertApiToken: (t, hash) => run('INSERT INTO api_tokens VALUES (?, ?, ?, ?, ?, ?, ?, ?)', t.id, t.userId, t.name, t.scope, hash, t.createdAt, t.expiresAt ?? null, null),
    apiTokens: (userId) => db.prepare('SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC, rowid DESC').all(userId).map(toApiToken),
    apiTokenByHash(hash) {
      const row = one('SELECT * FROM api_tokens WHERE token_hash = ?', hash);
      return row && toApiToken(row);
    },
    touchApiToken: (id, at) => run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', at, id),
    deleteApiToken: (id) => run('DELETE FROM api_tokens WHERE id = ?', id),

    audit: (at, userId, action, target) => run('INSERT INTO audit_log (at, user_id, action, target) VALUES (?, ?, ?, ?)', at, userId ?? null, action, target),
  };
}
