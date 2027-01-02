import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { render } from '@deploy/core';
import { githubGateway } from '../src/index.ts';

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

const check = (name: string, suite: number, conclusion: string | null) => ({
  name, conclusion, status: conclusion ? 'completed' : 'in_progress', check_suite: { id: suite },
});
const ci = check('test', 1, 'success');
const manual = check('package (linux)', 2, null);
const workflowRuns = [{ event: 'push', check_suite_id: 1 }, { event: 'workflow_dispatch', check_suite_id: 2 }];

/** A GitHub that gives a token and answers the rest as told. */
async function github(t: TestContext, answer: (path: string, query: URLSearchParams) => object, status = (_path: string) => 200) {
  const server = createServer((req, res) => {
    const url = new URL(req.url!, 'http://localhost');
    const json = (code: number, body: object) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (url.pathname.endsWith('/installation')) return json(200, { id: 1 });
    if (url.pathname.endsWith('/access_tokens')) return json(200, { token: 'installation' });
    return json(status(url.pathname), answer(url.pathname, url.searchParams));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

async function checks(t: TestContext, { checkRuns = [] as object[], runs = workflowRuns as object[], runsStatus = 200, workflows = [] as string[] }) {
  const url = await github(t, (path, query) => {
    if (path.endsWith('/check-runs')) return { total_count: checkRuns.length, check_runs: checkRuns };
    const page = Number(query.get('page') ?? 1);
    return { workflow_runs: runs.slice((page - 1) * 100, page * 100) };
  }, (path) => (path.endsWith('/actions/runs') ? runsStatus : 200));
  return { result: await githubGateway({ web: url, api: url }).checks(1, privateKey, 'acme/app', 'a'.repeat(40), workflows) };
}

test('a manually run workflow is not CI', async (t) => {
  assert.deepEqual((await checks(t, { checkRuns: [ci, manual] })).result, { ok: true, detail: '' });
});

test('a failing check of a push still blocks', async (t) => {
  assert.deepEqual((await checks(t, { checkRuns: [check('test', 1, 'failure'), manual] })).result, { ok: false, detail: 'test (failure)' });
});

test('checks of other apps count', async (t) => {
  assert.deepEqual((await checks(t, { checkRuns: [ci, check('external', 3, 'failure')] })).result, { ok: false, detail: 'external (failure)' });
});

test('a commit with only manual workflows has no checks', async (t) => {
  assert.equal((await checks(t, { checkRuns: [manual] })).result.ok, false);
});

test('without access to the workflow runs every check counts', async (t) => {
  assert.deepEqual((await checks(t, { checkRuns: [ci, manual], runsStatus: 403 })).result, { ok: false, detail: 'package (linux) (in_progress)' });
});

const run = (file: string, conclusion: string | null, suffix = '') => ({
  name: file, path: `.github/workflows/${file}.yml${suffix}`, status: conclusion ? 'completed' : 'in_progress', conclusion, event: 'workflow_dispatch',
});
const chosen = (...files: string[]) => files.map((file) => `.github/workflows/${file}.yml`);

test('only the chosen workflows count, a manual run included', async (t) => {
  const { result } = await checks(t, { runs: [run('ci', 'success', '@main'), run('desktop', 'failure')], workflows: chosen('ci') });
  assert.deepEqual(result, { ok: true, detail: '' });
});

test('the newest run of a chosen workflow decides', async (t) => {
  const { result } = await checks(t, { runs: [run('ci', 'failure'), run('ci', 'success')], workflows: chosen('ci') });
  assert.deepEqual(result, { ok: false, detail: 'ci (failure)' });
});

test('a chosen workflow without a run blocks', async (t) => {
  const { result } = await checks(t, { runs: [run('ci', null)], workflows: chosen('ci', 'lint') });
  assert.equal(result.ok, false);
  assert.equal(render(result.detail), 'ci (in_progress), .github/workflows/lint.yml did not run on that commit');
});

test('chosen workflows are looked for past the first hundred runs', async (t) => {
  const runs = [...Array.from({ length: 100 }, () => run('desktop', 'success')), run('ci', 'success')];
  const { result } = await checks(t, { runs, workflows: chosen('ci') });
  assert.equal(result.ok, true);
});

test('chosen workflows that cannot be read block the deploy', async (t) => {
  await assert.rejects(checks(t, { runsStatus: 403, workflows: chosen('ci') }), /Actions: read/);
});

test('only active workflows with a file in the repository are listed', async (t) => {
  const url = await github(t, () => ({
    workflows: [
      { name: 'CI', path: '.github/workflows/ci.yml', state: 'active' },
      { name: 'Old', path: '.github/workflows/old.yml', state: 'disabled_manually' },
      { name: 'Pages', path: 'dynamic/pages/pages-build-deployment', state: 'active' },
    ],
  }));
  assert.deepEqual(await githubGateway({ web: url, api: url }).workflows(1, privateKey, 'acme/app'), [{ name: 'CI', path: '.github/workflows/ci.yml' }]);
});
