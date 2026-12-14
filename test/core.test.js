import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRuns } from '../src/transcripts.js';
import { categorize } from '../src/categorize.js';
import { gradesPath, readGrades, appendGrade } from '../src/grades.js';
import { buildReport, recommendationText } from '../src/report.js';

const ROOT = fileURLToPath(new URL('./fixtures/projects', import.meta.url));
const byId = (runs, id) => runs.find((r) => r.id === id);

test('readRuns: dedupes split messages, picks model, duration, interrupted', () => {
  const { runs, malformedLines, skipped } = readRuns(ROOT);
  assert.equal(runs.length, 6);
  assert.equal(skipped, 0);
  assert.equal(malformedLines, 1);
  const a1 = byId(runs, 'a1000001');
  assert.equal(a1.inputTokens, 100 + 1000 + 2000 + 10 + 3000);
  assert.equal(a1.outputTokens, 250);
  assert.equal(a1.toolCalls, 2);
  assert.equal(a1.durationMs, 60000);
  assert.equal(a1.requestedModel, 'sonnet');
  assert.equal(a1.model, 'claude-sonnet-5-5');
  assert.equal(a1.category, 'research');
  assert.equal(a1.project, '/tmp/demo');
  assert.equal(byId(runs, 'a3000003').interrupted, true);
  assert.equal(a1.interrupted, false);
});

test('readRuns: missing meta, mixed models, malformed line', () => {
  const { runs } = readRuns(ROOT);
  const a4 = byId(runs, 'a4000004');
  assert.equal(a4.requestedModel, null);
  assert.equal(a4.model, 'claude-sonnet-5-5'); // 2 sonnet messages vs 1 haiku
  assert.equal(a4.description, '');
  assert.equal(a4.category, 'fix');
  assert.equal(byId(runs, 'a5000005').outputTokens, 300);
  assert.deepEqual(runs.map((r) => r.start), [...runs.map((r) => r.start)].sort().reverse());
});

test('readRuns: missing root yields nothing', () => {
  assert.deepEqual(readRuns(path.join(ROOT, 'nope')).runs, []);
});

test('categorize', () => {
  const cases = {
    'Review the auth module': 'review',
    'Überprüfe den Code': 'review',
    'Du setzt D-59 um. Prüfe danach die Tests': 'implement',
    'Fix the failing test': 'fix',
    'Write tests for parser': 'test',
    'Teste die Funktion': 'test',
    'Refactor the cli': 'refactor',
    'Recherche im Web': 'research',
    'Find all usages': 'search',
    'Suche nach Aufrufen': 'search',
    'Update the README': 'docs',
    'Implement login': 'implement',
    'such as this': 'other',
    'address the thing': 'other',
    '': 'other',
  };
  for (const [text, cat] of Object.entries(cases)) assert.equal(categorize(text), cat, text);
});

test('gradesPath resolution order', () => {
  assert.equal(gradesPath('/x/g.jsonl', { SUBAGENT_SCORECARD_GRADES: '/y' }), '/x/g.jsonl');
  assert.equal(gradesPath(undefined, { SUBAGENT_SCORECARD_GRADES: '/y' }), '/y');
  assert.equal(gradesPath(undefined, { XDG_DATA_HOME: '/z' }), path.join('/z', 'subagent-scorecard', 'grades.jsonl'));
  assert.equal(gradesPath(undefined, {}), path.join(os.homedir(), '.local', 'share', 'subagent-scorecard', 'grades.jsonl'));
});

test('grade store: creates dir, newest line wins, tolerates torn lines', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sc-')), 'deep', 'g.jsonl');
  const run = readRuns(ROOT).runs[0];
  assert.equal(readGrades(file).size, 0);
  appendGrade(file, run, 'D', 'bad');
  fs.appendFileSync(file, '{"torn\n');
  appendGrade(file, run, 'A', 'redone', 'review');
  const g = readGrades(file).get(run.id);
  assert.equal(g.grade, 'A');
  assert.equal(g.category, 'review');
  assert.equal(g.model, run.model);
  assert.equal(g.inputTokens, run.inputTokens);
});

const g = (model, grade, category = 'research') => ({ id: Math.random().toString(), model, grade, category, durationMs: 1000, inputTokens: 10, outputTokens: 5 });

test('report: cheapest qualifying model, costlier note', () => {
  const grades = [
    ...['A', 'B', 'B'].map((x) => g('claude-haiku-5-5', x)),
    ...['A', 'A'].map((x) => g('claude-opus-5-5', x)),
  ];
  const c = buildReport(grades, 3).categories[0];
  assert.equal(c.recommendation, 'claude-haiku-5-5');
  assert.match(recommendationText(c, 3), /costlier model used.*opus-5-5 x2/);
});

test('report: skips cheap model that is too weak or too small', () => {
  const grades = [
    ...['C', 'C', 'B'].map((x) => g('claude-haiku-5-5', x)), // avg 2.33
    ...['B', 'B', 'A'].map((x) => g('claude-sonnet-5-5', x)),
  ];
  const c = buildReport(grades, 3).categories[0];
  assert.equal(c.recommendation, 'claude-sonnet-5-5');
  assert.doesNotMatch(recommendationText(c, 3), /costlier/);
});

test('report: not enough data', () => {
  const c = buildReport([g('claude-haiku-5-5', 'A'), g('claude-sonnet-5-5', 'A')], 3).categories[0];
  assert.equal(c.recommendation, null);
  assert.match(recommendationText(c, 3), /not enough data \(2 graded/);
  assert.equal(buildReport([g('claude-haiku-5-5', 'A')], 1).categories[0].recommendation, 'claude-haiku-5-5');
});
