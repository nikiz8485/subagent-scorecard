import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/subagent-scorecard.js', import.meta.url));
const ROOT = fileURLToPath(new URL('./fixtures/projects', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-cli-'));
const grades = path.join(tmp, 'grades.jsonl');

const cli = (...args) => new Promise((resolve) => {
  execFile(process.execPath, [BIN, '--root', ROOT, '--grades', grades, ...args], (error, stdout, stderr) =>
    resolve({ code: error ? error.code : 0, stdout, stderr }));
});

test('--help and --version', async () => {
  const h = await cli('--help');
  assert.match(h.stdout, /Usage:/);
  const v = await cli('--version');
  assert.equal(v.stdout.trim(), JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version);
});

test('list shows runs and reports the malformed line', async () => {
  const r = await cli('list');
  assert.equal(r.code, 0);
  assert.match(r.stdout, /a1000001/);
  assert.match(r.stderr, /1 malformed lines/);
  const j = JSON.parse((await cli('list', '--json')).stdout);
  assert.equal(j.length, 6);
  assert.equal((await cli('list', '--project', 'nomatch')).stdout.trim(), 'no runs found');
  assert.equal((await cli('list', '--since', '1d')).stdout.trim(), 'no runs found');
});

test('show with prefix', async () => {
  const r = await cli('show', 'a30');
  assert.match(r.stdout, /interrupted\s+true/);
  assert.match(r.stdout, /Review the auth module/);
});

test('grade validates input', async () => {
  assert.equal((await cli('grade', 'a', 'A')).code, 2); // ambiguous
  assert.equal((await cli('grade', 'zzz', 'A')).code, 2);
  assert.equal((await cli('grade', 'a2000002', 'E')).code, 2);
  assert.equal((await cli('grade', 'a2000002', 'A', '--category', 'nope')).code, 2);
  assert.equal((await cli('bogus')).code, 2);
  const r = await cli('grade', 'a2000002', 'A', 'fine');
  assert.equal(r.code, 0);
  assert.match((await cli('grade', 'a2000002', 'x')).stderr, /grade must be/);
});

test('grade, regrade, ungraded, report', async () => {
  await cli('grade', 'a2000002', 'B', 'one nit');
  await cli('grade', 'a1000001', 'A', 'ok');
  await cli('grade', 'a6000006', 'A', 'ok');
  await cli('grade', 'a5000005', 'C', '--category', 'docs');
  const lines = fs.readFileSync(grades, 'utf8').trim().split('\n');
  assert.ok(lines.length >= 5); // regrade appended
  const un = JSON.parse((await cli('list', '--ungraded', '--json')).stdout);
  assert.deepEqual(un.map((r) => r.id).sort(), ['a3000003', 'a4000004']);
  const rep = await cli('report', '--min-samples', '1');
  assert.equal(rep.code, 0);
  assert.match(rep.stdout, /research \(3 graded\)/);
  assert.match(rep.stdout, /Recommendation: claude-haiku-5-5 .*costlier model used.*claude-opus-5-5 x1/);
  assert.match(rep.stdout, /docs \(1 graded\)/);
  assert.match((await cli('report')).stdout, /not enough data/);
  assert.equal((await cli('report', '--min-samples', '0')).code, 2);
});
