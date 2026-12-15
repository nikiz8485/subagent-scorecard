import fs from 'node:fs';
import { defaultRoot, readRuns } from './transcripts.js';
import { gradesPath, readGrades, appendGrade, GRADES } from './grades.js';
import { CATEGORIES } from './categorize.js';
import { runHook } from './hook.js';
import { buildReport, recommendationText, formatAvg } from './report.js';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export class UsageError extends Error {}

const HELP = `subagent-scorecard ${pkg.version}
Grade Claude Code subagent runs and find the cheapest model that is good enough per task kind.

Usage:
  subagent-scorecard list [--ungraded] [--since 7d|YYYY-MM-DD] [--project <substr>] [--json]
  subagent-scorecard show <id>
  subagent-scorecard grade <id> <A|B|C|D> [note...] [--category <c>]
  subagent-scorecard report [--since ...] [--project ...] [--min-samples 3] [--json]
  subagent-scorecard hook [--no-brief] [--no-model]   (PreToolUse hook, JSON on stdin)

Global options:
  --root <dir>     transcript root (default: $CLAUDE_CONFIG_DIR/projects or ~/.claude/projects)
  --grades <file>  grades file (default: $SUBAGENT_SCORECARD_GRADES or the XDG data dir)
  --help, --version

Ids may be shortened to any unique prefix. Categories: ${CATEGORIES.join(', ')}.
Exit codes: 0 ok, 1 error, 2 usage error.
`;

const VALUE_FLAGS = ['root', 'grades', 'since', 'project', 'category', 'min-samples'];
const BOOL_FLAGS = ['ungraded', 'json', 'help', 'version', 'no-brief', 'no-model'];

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { pos.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith('--')) { pos.push(a); continue; }
    const [name, inline] = a.slice(2).split(/=(.*)/s);
    if (BOOL_FLAGS.includes(name)) opts[name] = true;
    else if (VALUE_FLAGS.includes(name)) {
      const v = inline ?? argv[++i];
      if (v === undefined) throw new UsageError(`--${name} needs a value`);
      opts[name] = v;
    } else throw new UsageError(`unknown option --${name}`);
  }
  return { opts, pos };
}

function parseSince(s) {
  const rel = /^(\d+)([dh])$/.exec(s);
  if (rel) return Date.now() - Number(rel[1]) * (rel[2] === 'd' ? 86400000 : 3600000);
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && Number.isFinite(Date.parse(s))) return Date.parse(s);
  throw new UsageError(`bad --since "${s}" (use 7d, 12h or YYYY-MM-DD)`);
}

function filterBy(items, opts, get) {
  const since = opts.since ? parseSince(opts.since) : null;
  return items.filter((x) => {
    const { start, project } = get(x);
    if (since !== null && !(Date.parse(start) >= since)) return false;
    if (opts.project && !(project || '').includes(opts.project)) return false;
    return true;
  });
}

const fmtDur = (ms) => {
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
};
const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const fmtDate = (iso) => iso.slice(0, 16).replace('T', ' ');

function table(rows, rightCols = []) {
  const w = rows[0].map((_, c) => Math.max(...rows.map((r) => String(r[c]).length)));
  return rows.map((r) => r.map((v, c) => (rightCols.includes(c) ? String(v).padStart(w[c]) : String(v).padEnd(w[c]))).join('  ').trimEnd());
}

function loadRuns(opts, err) {
  const { runs, skipped, malformedLines } = readRuns(opts.root || defaultRoot());
  if (skipped) err(`${skipped} files skipped`);
  if (malformedLines) err(`${malformedLines} malformed lines ignored`);
  return runs;
}

function resolveId(runs, prefix) {
  const hits = runs.filter((r) => r.id.startsWith(prefix));
  if (!hits.length) throw new UsageError(`no run matches id "${prefix}"`);
  if (hits.length > 1) throw new UsageError(`id "${prefix}" is ambiguous: ${hits.slice(0, 5).map((r) => r.id.slice(0, 12)).join(', ')}`);
  return hits[0];
}

export function run(argv, { out, err } = {}) {
  out ??= (s) => process.stdout.write(s + '\n');
  err ??= (s) => process.stderr.write(s + '\n');
  const { opts, pos } = parseArgs(argv);
  if (opts.version) return out(pkg.version);
  const [cmd, ...rest] = pos;
  if (opts.help || !cmd || cmd === 'help') return out(HELP.trimEnd());
  const gfile = gradesPath(opts.grades);

  if (cmd === 'hook') {
    let stdin = '';
    try { stdin = fs.readFileSync(0, 'utf8'); } catch { /* no stdin: stay silent */ }
    const o = runHook(stdin, { brief: !opts['no-brief'], model: !opts['no-model'], grades: opts.grades });
    if (o) out(o);
    return;
  }

  if (cmd === 'list') {
    const grades = readGrades(gfile);
    let runs = filterBy(loadRuns(opts, err), opts, (r) => r);
    if (opts.ungraded) runs = runs.filter((r) => !grades.has(r.id));
    if (opts.json) return out(JSON.stringify(runs.map((r) => ({ ...r, grade: grades.get(r.id)?.grade ?? null })), null, 2));
    if (!runs.length) return out('no runs found');
    const room = Math.max(20, (process.stdout.columns || 120) - 72);
    const clip = (s) => (s.length > room ? s.slice(0, room - 1) + '…' : s);
    const head = ['id', 'date', 'model', 'category', 'time', 'in/out', 'grade', 'description'];
    const rows = runs.map((r) => [r.id.slice(0, 8), fmtDate(r.start), (r.model || '?').replace(/^claude-/, ''), r.category,
      fmtDur(r.durationMs), `${fmtTok(r.inputTokens)}/${fmtTok(r.outputTokens)}`, grades.get(r.id)?.grade ?? '-',
      clip(r.description || r.prompt.replace(/\s+/g, ' '))]);
    out(table([head, ...rows]).join('\n'));
    return;
  }

  if (cmd === 'show') {
    if (rest.length !== 1) throw new UsageError('usage: show <id>');
    const r = resolveId(loadRuns(opts, err), rest[0]);
    const g = readGrades(gfile).get(r.id);
    const { prompt, ...fields } = r;
    for (const [k, v] of Object.entries({ ...fields, grade: g ? `${g.grade}${g.note ? ` (${g.note})` : ''}` : '-' })) out(`${k.padEnd(15)}${v}`);
    out(`\nprompt (first 600 chars):\n${prompt.slice(0, 600)}`);
    return;
  }

  if (cmd === 'grade') {
    const [idArg, gradeArg, ...noteWords] = rest;
    if (!idArg || !gradeArg) throw new UsageError('usage: grade <id> <A|B|C|D> [note...] [--category <c>]');
    const grade = gradeArg.toUpperCase();
    if (!GRADES.includes(grade)) throw new UsageError(`grade must be one of ${GRADES.join(', ')}, got "${gradeArg}"`);
    if (opts.category && !CATEGORIES.includes(opts.category)) throw new UsageError(`unknown category "${opts.category}" (${CATEGORIES.join(', ')})`);
    const r = resolveId(loadRuns(opts, err), idArg);
    const line = appendGrade(gfile, r, grade, noteWords.join(' '), opts.category || r.category);
    return out(`graded ${r.id.slice(0, 8)} (${line.model || '?'}, ${line.category}) as ${grade}`);
  }

  if (cmd === 'report') {
    const min = opts['min-samples'] === undefined ? 3 : Number(opts['min-samples']);
    if (!Number.isInteger(min) || min < 1) throw new UsageError('--min-samples must be a positive integer');
    const grades = filterBy([...readGrades(gfile).values()], opts, (g) => g);
    const rep = buildReport(grades, min);
    if (opts.json) return out(JSON.stringify(rep, null, 2));
    if (!rep.categories.length) return out('no graded runs yet');
    const parts = [];
    for (const c of rep.categories) {
      const head = ['model', 'runs', 'avg grade', 'A/B', 'median time', 'median in', 'median out'];
      const rows = c.rows.map((r) => [r.model.replace(/^claude-/, ''), r.n, formatAvg(r.avg), `${Math.round(r.goodShare * 100)}%`,
        fmtDur(r.medianDurationMs), fmtTok(r.medianInputTokens), fmtTok(r.medianOutputTokens)]);
      parts.push([`${c.category} (${c.total} graded)`, ...table([head, ...rows], [1, 3, 4, 5, 6]).map((l) => '  ' + l),
        `  Recommendation: ${recommendationText(c, min)}`].join('\n'));
    }
    return out(parts.join('\n\n'));
  }

  throw new UsageError(`unknown command "${cmd}" (try --help)`);
}
