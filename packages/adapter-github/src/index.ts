import { createPrivateKey, createSign } from 'node:crypto';
import { DomainError, msg, type GitHubGateway, type Message } from '@deploy/core';

export { ghcrRegistry } from './registry.ts';

/** Only avatars from the domain the CSP allows are accepted. */
const profile = (user: { id: unknown; login: unknown; name?: unknown; avatar_url?: unknown }) => ({
  id: Number(user.id),
  login: String(user.login),
  name: user.name ? String(user.name) : undefined,
  avatarUrl: String(user.avatar_url ?? '').startsWith('https://avatars.githubusercontent.com/') ? String(user.avatar_url) : undefined,
});

export interface GitHubUrls { web: string; api: string }
export const GITHUB: GitHubUrls = { web: 'https://github.com', api: 'https://api.github.com' };

const PASSING = ['success', 'neutral', 'skipped'];
const MAX_PAGES = 10;
interface WorkflowRun { name: string; path: string; status: string; conclusion: string | null }

const passed = ({ status, conclusion }: { status: string; conclusion: string | null }) =>
  status === 'completed' && PASSING.includes(conclusion ?? '');
const join = (items: Message[]) => items.reduce((first, second) => msg('{first}, {second}', { first, second }));

/** Events that run CI by themselves; anything else, such as a manual release workflow, is not CI. */
const CI_EVENTS = ['push', 'pull_request', 'pull_request_target', 'merge_group'];

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

export function appJwt(appId: number, privateKey: string, now = Date.now()): string {
  let key;
  try {
    key = createPrivateKey(privateKey);
  } catch {
    throw new DomainError('invalid_app', 'The private key is not valid PEM.');
  }
  const seconds = Math.floor(now / 1000);
  const body = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({ iat: seconds - 60, exp: seconds + 540, iss: String(appId) })}`;
  return `${body}.${createSign('RSA-SHA256').update(body).sign(key, 'base64url')}`;
}

export function githubGateway(urls: GitHubUrls = GITHUB): GitHubGateway {
  async function call(url: string, init: RequestInit = {}) {
    const response = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(10_000),
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'deploy-dashboard', ...init.headers },
    }).catch(() => {
      throw new DomainError('github_error', 'Could not connect to GitHub.');
    });
    return { status: response.status, ok: response.ok, body: (await response.json().catch(() => ({}))) as any };
  }

  /** Token of the installation that covers that repository. */
  async function repoToken(appId: number, privateKey: string, repo: string) {
    const headers = { authorization: `Bearer ${appJwt(appId, privateKey)}` };
    const installation = await call(`${urls.api}/repos/${repo}/installation`, { headers });
    if (!installation.ok) throw new DomainError('github_error', 'The GitHub App is not installed in {repo}.', { repo });
    const token = await call(`${urls.api}/app/installations/${installation.body.id}/access_tokens`, { method: 'POST', headers });
    if (!token.ok) throw new DomainError('github_error', 'Could not get access to the repository.');
    return { authorization: `Bearer ${token.body.token}` };
  }

  /**
   * Check suites of workflows that are not CI. Only a run known to be one of those is left out: without the
   * Actions: read permission (private repositories) nothing is, so every check keeps counting.
   */
  async function nonCiSuites(headers: { authorization: string }, repo: string, sha: string) {
    const list = await call(`${urls.api}/repos/${repo}/actions/runs?head_sha=${sha}&per_page=100`, { headers });
    if (!list.ok) return new Set<number>();
    const runs = list.body.workflow_runs as { event: string; check_suite_id: number }[];
    return new Set(runs.filter((r) => !CI_EVENTS.includes(r.event)).map((r) => r.check_suite_id));
  }

  /**
   * Judges only the chosen workflows, by their newest run on the commit whatever started it. One without a run
   * fails: a deploy is never let through on CI that did not happen.
   */
  async function chosenChecks(headers: { authorization: string }, repo: string, sha: string, workflows: string[]) {
    const newest = new Map<string, WorkflowRun>();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const list = await call(`${urls.api}/repos/${repo}/actions/runs?head_sha=${sha}&per_page=100&page=${page}`, { headers });
      if (!list.ok) throw new DomainError('github_error', 'Could not read CI. The App needs the Actions: read permission.');
      const runs = list.body.workflow_runs as WorkflowRun[];
      // Newest first: the first run seen of a workflow is the one that counts.
      for (const run of runs) {
        const path = run.path.split('@')[0]!;
        if (!newest.has(path)) newest.set(path, run);
      }
      if (runs.length < 100 || workflows.every((path) => newest.has(path))) break;
    }
    const bad = workflows.flatMap((path): Message[] => {
      const run = newest.get(path);
      if (!run) return [msg('{workflow} did not run on that commit', { workflow: path })];
      return passed(run) ? [] : [`${run.name} (${run.conclusion ?? run.status})`];
    });
    return { ok: !bad.length, detail: bad.length ? join(bad) : '' };
  }

  return {
    async checks(appId, privateKey, repo, sha, workflows) {
      const headers = await repoToken(appId, privateKey, repo);
      if (workflows.length) return chosenChecks(headers, repo, sha, workflows);
      const list = await call(`${urls.api}/repos/${repo}/commits/${sha}/check-runs?per_page=100`, { headers });
      if (!list.ok) throw new DomainError('github_error', 'Could not read CI. The App needs the Checks: read permission.');
      const all = list.body.check_runs as { name: string; status: string; conclusion: string | null; check_suite?: { id: number } }[];
      if (list.body.total_count > all.length) return { ok: false, detail: msg('it has more than 100 checks and they cannot all be reviewed.') };
      const ignored = await nonCiSuites(headers, repo, sha);
      const runs = all.filter((r) => !ignored.has(r.check_suite?.id ?? 0));
      if (!runs.length) return { ok: false, detail: msg('that commit has no checks.') };
      const bad = runs.filter((r) => !passed(r));
      return { ok: !bad.length, detail: bad.map((r) => `${r.name} (${r.conclusion ?? r.status})`).join(', ') };
    },
    async workflows(appId, privateKey, repo) {
      const headers = await repoToken(appId, privateKey, repo);
      const found: { name: string; path: string }[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const list = await call(`${urls.api}/repos/${repo}/actions/workflows?per_page=100&page=${page}`, { headers });
        if (!list.ok) throw new DomainError('github_error', 'Could not read the workflows. The App needs the Actions: read permission.');
        const workflows = list.body.workflows as { name: string; path: string; state: string }[];
        // GitHub also lists generated ones, such as Pages, which have no file in the repository.
        found.push(...workflows.filter((w) => w.state === 'active' && w.path.startsWith('.github/workflows/')).map(({ name, path }) => ({ name, path })));
        if (workflows.length < 100) break;
      }
      return found.sort((a, b) => a.name.localeCompare(b.name));
    },
    async cloneToken(appId, privateKey, repo) {
      return (await repoToken(appId, privateKey, repo)).authorization.slice('Bearer '.length);
    },
    async releases(appId, privateKey, repo) {
      const list = await call(`${urls.api}/repos/${repo}/releases?per_page=50`, { headers: await repoToken(appId, privateKey, repo) });
      if (!list.ok) throw new DomainError('github_error', 'Could not read the releases. The App needs the Contents: read permission.');
      return (list.body as any[]).filter((r) => !r.draft).map((r) => ({
        tag: String(r.tag_name), name: String(r.name || r.tag_name), publishedAt: String(r.published_at), prerelease: Boolean(r.prerelease),
      }));
    },
    async file(appId, privateKey, repo, path, ref) {
      const headers = await repoToken(appId, privateKey, repo);
      const query = ref ? `?ref=${encodeURIComponent(ref)}` : '';
      const response = await fetch(`${urls.api}/repos/${repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}${query}`, {
        signal: AbortSignal.timeout(10_000),
        headers: { ...headers, accept: 'application/vnd.github.raw+json', 'user-agent': 'deploy-dashboard' },
      }).catch(() => undefined);
      return response?.ok ? (await response.text()).slice(0, 100_000) : undefined;
    },

    async commitOf(appId, privateKey, repo, ref) {
      const commit = await call(`${urls.api}/repos/${repo}/commits/${encodeURIComponent(ref)}`, { headers: await repoToken(appId, privateKey, repo) });
      if (!commit.ok) throw new DomainError('github_error', 'The commit of {ref} was not found.', { ref });
      return String(commit.body.sha);
    },
    async describeApp(appId, privateKey) {
      const { ok, body } = await call(`${urls.api}/app`, { headers: { authorization: `Bearer ${appJwt(appId, privateKey)}` } });
      if (!ok) throw new DomainError('invalid_app', 'GitHub rejected the App ID or the private key.');
      return { owner: String(body.owner?.login), clientId: String(body.client_id) };
    },
    async installUrl(appId, privateKey) {
      const { ok, body } = await call(`${urls.api}/app`, { headers: { authorization: `Bearer ${appJwt(appId, privateKey)}` } });
      if (!ok) throw new DomainError('github_error', 'GitHub rejected the App ID or the private key.');
      return `${urls.web}/apps/${encodeURIComponent(String(body.slug))}/installations/new`;
    },
    async checkSecret(clientId, clientSecret) {
      // With a made-up code GitHub tells wrong credentials apart from a wrong code.
      const answer = await call(`${urls.web}/login/oauth/access_token`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: 'check' }),
      });
      return answer.body.error !== 'incorrect_client_credentials';
    },
    authorizeUrl({ clientId, redirectUri, state, challenge }) {
      const query = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state, code_challenge: challenge, code_challenge_method: 'S256' });
      return `${urls.web}/login/oauth/authorize?${query}`;
    },
    async identify({ clientId, clientSecret, code, verifier, redirectUri }) {
      const token = await call(`${urls.web}/login/oauth/access_token`, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, redirect_uri: redirectUri }),
      });
      if (!token.body.access_token) throw new DomainError('github_error', 'GitHub did not accept the sign-in. Check the Client Secret and the callback URL.');
      const user = await call(`${urls.api}/user`, { headers: { authorization: `Bearer ${token.body.access_token}` } });
      if (!user.ok) throw new DomainError('github_error', 'Could not read the GitHub user.');
      return profile(user.body);
    },
    async repos(appId, privateKey) {
      const asApp = { authorization: `Bearer ${appJwt(appId, privateKey)}` };
      const installations = await call(`${urls.api}/app/installations?per_page=100`, { headers: asApp });
      if (!installations.ok) throw new DomainError('github_error', "Could not read the App's installations.");
      const repos: { fullName: string; private: boolean }[] = [];
      for (const { id } of installations.body as { id: number }[]) {
        const token = await call(`${urls.api}/app/installations/${id}/access_tokens`, { method: 'POST', headers: asApp });
        if (!token.ok) continue; // suspended installation
        for (let page = 1; page <= 10; page++) {
          const list = await call(`${urls.api}/installation/repositories?per_page=100&page=${page}`, { headers: { authorization: `Bearer ${token.body.token}` } });
          if (!list.ok) throw new DomainError('github_error', 'Could not read the repositories.');
          repos.push(...list.body.repositories.map((r: any) => ({ fullName: String(r.full_name), private: Boolean(r.private) })));
          if (list.body.repositories.length < 100) break;
        }
      }
      return repos.sort((a, b) => a.fullName.localeCompare(b.fullName));
    },
    async userByLogin(login) {
      const { status, ok, body } = await call(`${urls.api}/users/${encodeURIComponent(login)}`);
      if (status === 404) return undefined;
      if (!ok) throw new DomainError('github_error', 'GitHub did not answer the user lookup.');
      return body.type === 'User' ? profile(body) : undefined;
    },
  };
}
