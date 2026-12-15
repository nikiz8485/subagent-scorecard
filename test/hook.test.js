import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/subagent-scorecard.js', import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-hook-'));
const grades = path.join(tmp, 'grades.jsonl');
const none = path.join(tmp, 'missing.jsonl');
const lines = (model, n, grade = 'A') => Array.from({ length: n }, (_, i) =>
  JSON.stringify({ id: `${model}-${i}`, model, category: 'research', grade, gradedAt: '2026-12-01T00:00:00Z' }));
fs.writeFileSync(grades, [...lines('claude-haiku-5-5', 3), ...lines('claude-opus-5-5', 1)].join('\n') + '\n');

const GOOD = 'Read src/parser.js and summarize how tokens are produced. Verify with npm test and return a short report with file names and line numbers. Do not edit anything. Keep the report under 200 words and list open questions at the end.';
const hook = (input, { args = [], env = {}, g = none } = {}) => {
  const r = spawnSync(process.execPath, [BIN, '--grades', g, 'hook', ...args], {
    input: typeof input === 'string' ? input : JSON.stringify(input), encoding: 'utf8', env: { ...process.env, ...env },
  });
  assert.equal(r.status, 0);
  return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
};
const agent = (tool_input, tool_name = 'Agent') => ({ tool_name, tool_input, cwd: tmp });

test('a complete brief gets no advice', () => assert.equal(hook(agent({ prompt: GOOD })), ''));
test('no path', () => assert.match(hook(agent({ prompt: GOOD.replace('src/parser.js', 'the parser') })), /no concrete file/));
test('path forms count', () => {
  for (const p of ['foo.py', '/abs/path', 'dir/', 'Dateien in lib/x.ts']) {
    assert.doesNotMatch(hook(agent({ prompt: GOOD.replace('src/parser.js', p) })), /no concrete file/, p);
  }
});
test('no verification, German keyword counts', () => {
  const p = GOOD.replace('Verify with npm test and return', 'Then return');
  assert.match(hook(agent({ prompt: p })), /no way to verify/);
  assert.doesNotMatch(hook(agent({ prompt: p + ' Bitte prüfen.' })), /no way to verify/);
});
test('no report format', () => {
  const p = GOOD.replace('summarize', 'explain').replace('return a short report with', 'list').replace('Keep the report', 'Keep it');
  assert.match(hook(agent({ prompt: p })), /no report format/);
  assert.doesNotMatch(hook(agent({ prompt: p + ' Berichte kurz.' })), /no report format/);
});
test('short brief', () => assert.match(hook(agent({ prompt: 'Fix src/a.js, run npm test, return a report.' })), /very short/));
test('explore agents are skipped, including the length rule', () => {
  assert.equal(hook(agent({ prompt: 'find it', subagent_type: 'Explore' })), '');
  assert.match(hook(agent({ prompt: 'find it', subagent_type: 'general-purpose' })), /very short/);
});
test('Task tool name works, other tools are silent', () => {
  assert.match(hook(agent({ prompt: 'x' }, 'Task')), /subagent-scorecard:/);
  assert.equal(hook({ tool_name: 'Bash', tool_input: { prompt: 'x' } }), '');
});
test('model hint only when a cheaper recommended model exists', () => {
  const p = { description: 'Research caching', prompt: GOOD.replace('summarize how tokens are produced', 'research caching options') };
  const hint = hook(agent({ ...p, model: 'opus' }), { g: grades });
  assert.match(hint, /For research tasks, haiku earned 4\.0 \(A\) in 3 graded runs; consider model: haiku\./);
  assert.match(hook(agent(p), { g: grades }), /inherits session model/);
  assert.doesNotMatch(hook(agent({ ...p, model: 'haiku' }), { g: grades }), /consider model/);
  assert.doesNotMatch(hook(agent({ ...p, model: 'claude-haiku-5-5' }), { g: grades }), /consider model/);
  assert.equal(hook(agent({ prompt: 'Fix src/a.js', model: 'opus' }), { g: grades, args: ['--no-brief'] }), '');
});
test('no grades file means no hint; --no-model and --no-brief', () => {
  const p = { description: 'Research caching', prompt: GOOD, model: 'opus' };
  assert.equal(hook(agent(p)), '');
  assert.equal(hook(agent(p), { g: grades, args: ['--no-model'] }), '');
  assert.equal(hook(agent({ ...p, prompt: 'research' }), { g: grades, args: ['--no-brief'] }).includes('very short'), false);
});
test('malformed stdin and opt-out are silent', () => {
  assert.equal(hook('{not json'), '');
  assert.equal(hook(''), '');
  assert.equal(hook({ tool_name: 'Agent' }), '');
  assert.equal(hook(agent({ prompt: 'x' }), { env: { SUBAGENT_SCORECARD_HOOK: 'off' } }), '');
});
