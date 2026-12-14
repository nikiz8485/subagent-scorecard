// shortcut: keyword heuristic, upgrade to user-defined rules if misclassification shows up
// The keyword that appears earliest wins: briefs state the task first and mention
// "test", "review" or "docs/" later as context. Ties go to the earlier rule.
const RULES = [
  ['review', ['review', 'audit', 'überprüf', 'begutacht']],
  ['fix', ['fix', 'bug', 'repair', 'debug', 'behebe', 'beheb', 'korrigier']],
  ['test', ['test']],
  ['refactor', ['refactor', 'rename', 'cleanup', 'clean up', 'simplif', 'migrat', 'umbenenn', 'umbau', 'aufräum', 'umstell']],
  ['research', ['research', 'investigat', 'compare', 'recherch', 'untersuch', 'vergleich']],
  ['search', ['search', 'find', 'locate', 'grep', 'such(?:e|en|t)(?![\\p{L}])', 'durchsuch', 'finde']],
  ['docs', ['documentation', 'document (?:the|this)', 'readme', 'changelog', 'dokumentier', 'doku(?![\\p{L}])']],
  ['implement', ['implement', 'add(?![\\p{L}])', 'build', 'create', 'write', 'feature', 'new ', 'baue', 'bau ', 'erstell', 'schreib', 'ergänz', 'umsetz', 'setzt', 'einbau', 'neue']],
].map(([cat, stems]) => [
  cat,
  // \b is ASCII-only in JS, so use a Unicode lookbehind for the word start.
  new RegExp(`(?<![\\p{L}\\p{N}])(?:${stems.join('|')})`, 'iu'),
]);

export const CATEGORIES = [...RULES.map(([c]) => c), 'other'];

/** Only the head of the prompt is used: long briefs mention every category somewhere. */
export const PROMPT_HEAD = 400;

/** @param {string} text description + head of the prompt */
export function categorize(text) {
  let best = 'other';
  let pos = Infinity;
  for (const [cat, re] of RULES) {
    const m = re.exec(text || '');
    // Generic verbs ("write", "add") often lead a more specific task: "write tests for X".
    const at = m ? m.index + (cat === 'implement' ? 30 : 0) : Infinity;
    if (at < pos) { pos = at; best = cat; }
  }
  return best;
}
