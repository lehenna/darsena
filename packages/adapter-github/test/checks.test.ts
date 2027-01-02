import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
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
const workflows = [{ event: 'push', check_suite_id: 1 }, { event: 'workflow_dispatch', check_suite_id: 2 }];

async function checks(t: TestContext, checkRuns: object[], runsStatus = 200) {
  const server = createServer((req, res) => {
    const json = (status: number, body: object) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    const path = req.url!.split('?')[0]!;
    if (path.endsWith('/installation')) return json(200, { id: 1 });
    if (path.endsWith('/access_tokens')) return json(200, { token: 'installation' });
    if (path.endsWith('/check-runs')) return json(200, { total_count: checkRuns.length, check_runs: checkRuns });
    if (path.endsWith('/actions/runs')) return json(runsStatus, { workflow_runs: workflows });
    return json(404, {});
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return githubGateway({ web: url, api: url }).checks(1, privateKey, 'acme/app', 'a'.repeat(40));
}

test('a manually run workflow is not CI', async (t) => {
  assert.deepEqual(await checks(t, [ci, manual]), { ok: true, detail: '' });
});

test('a failing check of a push still blocks', async (t) => {
  assert.deepEqual(await checks(t, [check('test', 1, 'failure'), manual]), { ok: false, detail: 'test (failure)' });
});

test('checks of other apps count', async (t) => {
  assert.deepEqual(await checks(t, [ci, check('external', 3, 'failure')]), { ok: false, detail: 'external (failure)' });
});

test('a commit with only manual workflows has no checks', async (t) => {
  assert.equal((await checks(t, [manual])).ok, false);
});

test('without access to the workflow runs every check counts', async (t) => {
  assert.deepEqual(await checks(t, [ci, manual], 403), { ok: false, detail: 'package (linux) (in_progress)' });
});
