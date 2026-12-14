import { GRADE_VALUE } from './grades.js';

const TIERS = ['haiku', 'sonnet', 'opus', 'fable'];
export const QUALIFY_AVG = 3.0;

/** Cheaper = lower. Unknown models sort last and are never recommended over a known one. */
export function tier(model) {
  const i = TIERS.findIndex((t) => (model || '').toLowerCase().includes(t));
  return i < 0 ? TIERS.length : i;
}

const LETTERS = [[3.85, 'A'], [3.5, 'A-'], [3.15, 'B+'], [2.85, 'B'], [2.5, 'B-'], [2.15, 'C+'], [1.85, 'C'], [1.5, 'C-'], [1.15, 'D+']];
export function formatAvg(avg) {
  const letter = (LETTERS.find(([min]) => avg >= min) || [0, 'D'])[1];
  return `${avg.toFixed(1)} (${letter})`;
}

export function median(xs) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** @param {object[]} grades latest grade per run (see readGrades) */
export function buildReport(grades, minSamples = 3) {
  const byCat = new Map();
  for (const g of grades) {
    const cat = g.category || 'other';
    const model = g.model || 'unknown';
    if (!byCat.has(cat)) byCat.set(cat, new Map());
    const models = byCat.get(cat);
    if (!models.has(model)) models.set(model, []);
    models.get(model).push(g);
  }
  const categories = [...byCat].sort(([a], [b]) => a.localeCompare(b)).map(([category, models]) => {
    const rows = [...models].map(([model, gs]) => {
      const vals = gs.map((g) => GRADE_VALUE[g.grade]);
      return {
        model, n: gs.length,
        avg: vals.reduce((a, b) => a + b, 0) / vals.length,
        goodShare: vals.filter((v) => v >= 3).length / vals.length,
        medianDurationMs: median(gs.map((g) => g.durationMs || 0)),
        medianInputTokens: median(gs.map((g) => g.inputTokens || 0)),
        medianOutputTokens: median(gs.map((g) => g.outputTokens || 0)),
      };
    }).sort((a, b) => tier(a.model) - tier(b.model) || a.model.localeCompare(b.model));
    const qualifying = rows.filter((r) => r.n >= minSamples && r.avg >= QUALIFY_AVG && tier(r.model) < TIERS.length);
    const best = qualifying[0] || null; // rows are sorted cheapest first
    const total = rows.reduce((a, r) => a + r.n, 0);
    const costlier = best ? rows.filter((r) => tier(r.model) > tier(best.model)) : [];
    return { category, rows, total, recommendation: best ? best.model : null, best, costlier };
  });
  return { minSamples, categories };
}

export function recommendationText(c, minSamples) {
  if (!c.best) return `not enough data (${c.total} graded; need ${minSamples}+ runs of one model averaging ${QUALIFY_AVG.toFixed(1)}+)`;
  let t = `${c.best.model} (${c.best.n} graded, avg ${formatAvg(c.best.avg)})`;
  if (c.costlier.length) {
    const used = c.costlier.map((r) => `${r.model} x${r.n}`).join(', ');
    t += `; costlier model used although ${c.best.model} qualifies: ${used}`;
  }
  return t;
}
