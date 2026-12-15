import { categorize, PROMPT_HEAD } from './categorize.js';
import { gradesPath, readGrades } from './grades.js';
import { buildReport, formatAvg, tier } from './report.js';

const TIER_NAMES = ['haiku', 'sonnet', 'opus', 'fable'];
const START = '(?<![\\p{L}\\p{N}])';
// shortcut: keyword heuristics (EN + DE), they miss paraphrases, upgrade if users report noise.
const PATH_RE = /(?:^|[\s("'`=])(?:[\w.~-]*\/[\w./-]*|[\w-]+\.[A-Za-z]\w{0,4})(?=$|[\s)"'`,:;.])/;
const VERIFY_RE = new RegExp(`${START}(?:test|pytest|cargo|build|lint|tsc|run|verif|check|prüf|bau(?:en)?(?![\\p{L}]))`, 'iu');
const REPORT_RE = new RegExp(`${START}(?:report|return|summar|respond with|bericht|melde)`, 'iu');
const MIN_LENGTH = 200;

/** @returns {string[]} advice lines about the prompt */
export function checkBrief(prompt, subagentType = '') {
  const readOnly = /explore|search|guide/i.test(subagentType);
  const out = [];
  if (readOnly) return out;
  if (!PATH_RE.test(prompt)) out.push('The brief names no concrete file or path.');
  if (!VERIFY_RE.test(prompt)) out.push('The brief names no way to verify the result (tests, build, lint, run).');
  if (!REPORT_RE.test(prompt)) out.push('The brief asks for no report format.');
  if (prompt.length < MIN_LENGTH) out.push(`The brief is very short (${prompt.length} chars); subagents start without your context.`);
  return out;
}

/** Reuses buildReport: the recommendation is the same one `report` prints. */
export function checkModel(description, prompt, model, grades) {
  const category = categorize(`${description || ''}\n${prompt.slice(0, PROMPT_HEAD)}`);
  const c = buildReport(grades).categories.find((x) => x.category === category);
  if (!c || !c.best) return [];
  const rt = tier(c.best.model);
  const known = typeof model === 'string' && model !== '';
  if (known && tier(model) <= rt) return []; // unknown models sort last, so only known cheaper-or-equal ones stop here
  if (known && tier(model) >= TIER_NAMES.length) return [];
  const cheaper = TIER_NAMES[rt];
  const used = known ? `You chose ${model}. ` : 'No model set (inherits session model). ';
  return [`${used}For ${category} tasks, ${cheaper} earned ${formatAvg(c.best.avg)} in ${c.best.n} graded runs; consider model: ${cheaper}.`];
}

/**
 * @param {string} stdin hook JSON
 * @returns {string} JSON to print, or '' for no advice
 */
export function runHook(stdin, { env = process.env, brief = true, model = true, grades } = {}) {
  try {
    if (env.SUBAGENT_SCORECARD_HOOK === 'off') return '';
    const input = JSON.parse(stdin);
    if (!['Agent', 'Task'].includes(input.tool_name)) return '';
    const ti = input.tool_input;
    if (!ti || typeof ti.prompt !== 'string') return '';
    const lines = [];
    if (brief) lines.push(...checkBrief(ti.prompt, ti.subagent_type || ''));
    if (model) {
      const g = readGrades(gradesPath(grades, env));
      if (g.size) lines.push(...checkModel(ti.description, ti.prompt, ti.model, [...g.values()]));
    }
    if (!lines.length) return '';
    return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: `subagent-scorecard:\n${lines.map((l) => `- ${l}`).join('\n')}` } });
  } catch {
    return '';
  }
}
