import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { categorize, PROMPT_HEAD } from './categorize.js';

export function defaultRoot(env = process.env) {
  return path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
}

function* transcriptFiles(root) {
  const dirs = (p) => {
    try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); }
    catch { return []; }
  };
  for (const proj of dirs(root)) {
    for (const sess of dirs(path.join(root, proj))) {
      const sub = path.join(root, proj, sess, 'subagents');
      let names = [];
      try { names = fs.readdirSync(sub); } catch { /* no subagents here */ }
      for (const n of names) if (/^agent-.+\.jsonl$/.test(n)) yield path.join(sub, n);
    }
  }
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.filter((c) => c && c.type === 'text').map((c) => c.text).join('\n');
}

function mostFrequent(items) {
  const counts = new Map();
  for (const i of items) counts.set(i, (counts.get(i) || 0) + 1);
  let best = null;
  for (const [k, n] of counts) if (best === null || n > counts.get(best)) best = k;
  return best;
}

/**
 * @param {string} file
 * @returns {{run: object|null, malformed: number}}
 */
function parseFile(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const events = [];
  let malformed = 0;
  for (const l of lines) {
    if (!l.trim()) continue;
    try {
      const o = JSON.parse(l);
      if (o && typeof o === 'object') events.push(o); else malformed++;
    } catch { malformed++; }
  }
  if (!events.length) return { run: null, malformed };

  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(file.replace(/\.jsonl$/, '.meta.json'), 'utf8')); } catch { /* meta is optional */ }

  const stamps = events.map((e) => Date.parse(e.timestamp)).filter(Number.isFinite);
  const start = Math.min(...stamps);
  const end = Math.max(...stamps);

  // One API message is spread over several lines with the same id and repeated usage: keep the last.
  const messages = new Map();
  const toolIds = new Set();
  let n = 0;
  let prompt = null;
  let interrupted = false;
  for (const e of events) {
    const m = e.message;
    if (e.type === 'user' && m) {
      const t = textOf(m.content);
      if (prompt === null) prompt = t;
      if (t.includes('[Request interrupted by user]')) interrupted = true;
    } else if (e.type === 'assistant' && m) {
      messages.set(m.id || `noid-${n++}`, m);
      if (Array.isArray(m.content)) {
        for (const c of m.content) if (c && c.type === 'tool_use') toolIds.add(c.id || `tu-${n++}`);
      }
    }
  }
  const msgs = [...messages.values()];
  let inputTokens = 0;
  let outputTokens = 0;
  for (const m of msgs) {
    const u = m.usage || {};
    inputTokens += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    outputTokens += u.output_tokens || 0;
  }
  const first = events[0];
  const description = meta.description || '';
  prompt = (prompt || '').slice(0, 2000);
  const base = path.basename(file, '.jsonl');
  return {
    malformed,
    run: {
      id: first.agentId || base.replace(/^agent-/, ''),
      session: first.sessionId || path.basename(path.dirname(path.dirname(file))),
      project: (events.find((e) => e.cwd) || {}).cwd || '',
      start: new Date(start).toISOString(),
      end: new Date(end).toISOString(),
      durationMs: end - start,
      agentType: meta.agentType || '',
      description,
      requestedModel: meta.model || null,
      model: mostFrequent(msgs.map((m) => m.model).filter((x) => x && x !== '<synthetic>')),
      prompt,
      category: categorize(`${description}\n${prompt.slice(0, PROMPT_HEAD)}`),
      outputTokens,
      inputTokens,
      toolCalls: toolIds.size,
      interrupted,
    },
  };
}

/** @returns {{runs: object[], skipped: number, malformedLines: number}} runs are newest first */
export function readRuns(root) {
  const runs = [];
  let skipped = 0;
  let malformedLines = 0;
  for (const f of transcriptFiles(root)) {
    try {
      const { run, malformed } = parseFile(f);
      malformedLines += malformed;
      if (run) runs.push(run); else skipped++;
    } catch { skipped++; }
  }
  runs.sort((a, b) => b.start.localeCompare(a.start));
  return { runs, skipped, malformedLines };
}
