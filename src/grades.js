import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const GRADES = ['A', 'B', 'C', 'D'];
export const GRADE_VALUE = { A: 4, B: 3, C: 2, D: 1 };

export function gradesPath(explicit, env = process.env) {
  if (explicit) return explicit;
  if (env.SUBAGENT_SCORECARD_GRADES) return env.SUBAGENT_SCORECARD_GRADES;
  const data = env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(data, 'subagent-scorecard', 'grades.jsonl');
}

/** Newest line per run id wins. @returns {Map<string, object>} */
export function readGrades(file) {
  const map = new Map();
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return map;
    throw e;
  }
  for (const l of text.split('\n')) {
    if (!l.trim()) continue;
    try {
      const g = JSON.parse(l);
      if (g && g.id && GRADE_VALUE[g.grade]) map.set(g.id, g);
    } catch { /* a torn line must not lose the other grades */ }
  }
  return map;
}

export function appendGrade(file, run, grade, note = '', category = run.category) {
  const line = {
    id: run.id, model: run.model, requestedModel: run.requestedModel, category,
    description: run.description, project: run.project, durationMs: run.durationMs,
    inputTokens: run.inputTokens, outputTokens: run.outputTokens, toolCalls: run.toolCalls,
    start: run.start, grade, note, gradedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(line) + '\n');
  return line;
}
