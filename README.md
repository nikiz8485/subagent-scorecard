# subagent-scorecard

When Claude Code hands work to subagents, you can pick a model for each one (haiku, sonnet, opus, fable). It is hard to know which model is good enough for which kind of task, so people tend to default to a larger one than they need. subagent-scorecard reads the subagent transcripts Claude Code keeps on your machine, lets you (or the main agent) grade each run from A to D, and reports the cheapest model that has reliably done each kind of task. It has no runtime dependencies and needs Node 20 or newer.

## Install

    npx github:nikiz8485/subagent-scorecard --help

or clone the repository and run `npm link` to get a `subagent-scorecard` command.

As a Claude Code plugin, which adds a skill that tells the main agent when to grade and when to check the report:

    /plugin marketplace add nikiz8485/subagent-scorecard
    /plugin install subagent-scorecard@subagent-scorecard

## Quick start

    subagent-scorecard list --ungraded --since 7d
    subagent-scorecard grade 3f9a1c2e B "needed one small fix"
    subagent-scorecard report

Commands:

- `list [--ungraded] [--since 7d|2026-12-01] [--project <substr>] [--json]`
- `show <id>`
- `grade <id> <A|B|C|D> [note...] [--category <c>]`
- `report [--since ...] [--project ...] [--min-samples 3] [--json]`
- `hook [--no-brief] [--no-model]` (reads PreToolUse JSON on stdin, see below)

Any unique prefix of an id works. `--root <dir>` and `--grades <file>` override the defaults. Exit codes: 0 ok, 1 error, 2 usage error.

## Example output

This is the output of the CLI run against the fixtures in `test/fixtures` (six small hand-written runs), after grading each one. Because the fixtures hold only one or two runs per model, `report` is run with `--min-samples 1`; the default is 3.

    $ subagent-scorecard list
    1 malformed lines ignored
    id        date              model       category  time   in/out    grade  description
    a6000006  2026-12-10 10:25  opus-5-5    research  1m30s  6.2k/900  A      Rate limiting research
    a5000005  2026-12-10 10:20  haiku-5-5   test      45s    460/300   B      Parser tests
    a4000004  2026-12-10 10:15  sonnet-5-5  fix       50s    470/155   B      Fix the failing login test in src/login.js.
    a3000003  2026-12-10 10:10  opus-5-5    review    1m00s  9.3k/400  C      Auth review
    a2000002  2026-12-10 10:05  haiku-5-5   research  30s    550/120   A      Pagination research
    a1000001  2026-12-10 10:00  sonnet-5-5  research  1m00s  6.1k/250  B      Recherche Caching-Bibliotheken

    $ subagent-scorecard report --min-samples 1
    fix (1 graded)
      model       runs  avg grade   A/B  median time  median in  median out
      sonnet-5-5     1  3.0 (B)    100%          50s        470         155
      Recommendation: claude-sonnet-5-5 (1 graded, avg 3.0 (B))
    
    research (3 graded)
      model       runs  avg grade   A/B  median time  median in  median out
      haiku-5-5      1  4.0 (A)    100%          30s        550         120
      sonnet-5-5     1  3.0 (B)    100%        1m00s       6.1k         250
      opus-5-5       1  4.0 (A)    100%        1m30s       6.2k         900
      Recommendation: claude-haiku-5-5 (1 graded, avg 4.0 (A)); costlier model used although claude-haiku-5-5 qualifies: claude-sonnet-5-5 x1, claude-opus-5-5 x1
    
    review (1 graded)
      model     runs  avg grade  A/B  median time  median in  median out
      opus-5-5     1  2.0 (C)     0%        1m00s       9.3k         400
      Recommendation: not enough data (1 graded; need 1+ runs of one model averaging 3.0+)
    
    test (1 graded)
      model      runs  avg grade   A/B  median time  median in  median out
      haiku-5-5     1  3.0 (B)    100%          45s        460         300
      Recommendation: claude-haiku-5-5 (1 graded, avg 3.0 (B))

## Hook: advice before a subagent starts

The plugin registers a PreToolUse hook for the Agent and Task tools (`hooks/hooks.json`, 5 second timeout). Before Claude Code starts a subagent it adds advice as context. It never blocks the call and exits 0 on any error or unreadable input. It reads only the grades file, no transcripts.

Two independent checks:

- Brief check: warns when the prompt names no file or path, names no way to verify (test, build, lint, run, check and similar), asks for no report format, or is shorter than 200 characters. English and German keywords. Agents whose `subagent_type` matches explore, search or guide are skipped.
- Model hint: categorizes the prompt like `report` does. If the grades recommend a model for that category and the chosen `model` is more expensive (haiku < sonnet < opus < fable), it suggests the cheaper one. If no model is set, it says the subagent inherits the session model and only hints.

Example, run by hand with a sample input and a grades file that holds three A grades for haiku in `research`:

    $ echo '{"tool_name":"Agent","tool_input":{"description":"Research caching","prompt":"Research caching libraries for the API and tell me which is best.","model":"opus"}}' | subagent-scorecard hook
    {"hookSpecificOutput":{"hookEventName":"PreToolUse","additionalContext":"subagent-scorecard:\n- The brief names no concrete file or path.\n- The brief names no way to verify the result (tests, build, lint, run).\n- The brief asks for no report format.\n- The brief is very short (65 chars); subagents start without your context.\n- You chose opus. For research tasks, haiku earned 4.0 (A) in 3 graded runs; consider model: haiku."}}

Options: `SUBAGENT_SCORECARD_HOOK=off` silences it; `hook --no-brief` and `hook --no-model` disable one check. Outside the plugin, add the same command to a PreToolUse hook in your settings.

Limits: both checks are keyword heuristics and can be wrong (a path in prose, a verification step described in other words, a misjudged category). The advice is a hint only: the subagent still starts with the original brief, so the advice mainly improves the next delegation. Model hints need a grades file with a qualifying recommendation (see `report`); without grades only the brief check runs.

## How grading works

A = used as is. B = one or two small fixes. C = substantial rework. D = unusable, or redone. Grade what the result needed, not how hard the task was.

Each run gets a category from a keyword match (English and German) on its description and the first 400 characters of its prompt: review, test, fix, refactor, research, search, docs, implement, or other. The keyword that appears first wins, because a brief usually states its task up front and mentions tests or docs later as context. Generic verbs like "write" or "add" give way to a more specific word right after them, so "write tests for the parser" counts as test. You can override the category with `--category` when grading.

`report` works per category. For each model it shows the number of graded runs, the average grade (A=4 to D=1), the share of A and B grades, and median duration and tokens. The recommendation is the cheapest model, in the order haiku, sonnet, opus, fable, that has at least `--min-samples` graded runs and an average of 3.0 (B) or better. If a costlier model was used for a category although a cheaper one qualifies, the report says so. Models are matched by substring of the model id; unknown models are never recommended.

Token counts come from the model that actually answered, de-duplicated by API message id, because Claude Code writes one message over several transcript lines.

## Where data is stored

Transcripts are only read, from `$CLAUDE_CONFIG_DIR/projects` or `~/.claude/projects`. Grades are appended to a JSONL file: `--grades`, else `$SUBAGENT_SCORECARD_GRADES`, else `$XDG_DATA_HOME/subagent-scorecard/grades.jsonl`, else `~/.local/share/subagent-scorecard/grades.jsonl`. Each grade stores a snapshot of the run (model, category, description, project path, duration, tokens), because Claude Code deletes old transcripts and the report should survive that. Regrading a run appends a new line and the newest wins. Nothing is sent over the network; the tool makes no network calls.

## Limitations

- Categories come from a keyword heuristic and will be wrong for some tasks. Override them when grading.
- Grades are subjective, and a handful of samples per model is a weak basis. The recommendation is a hint, not a measurement.
- Input token counts in transcripts may be incomplete or differ from what is billed.
- It depends on Claude Code's transcript format, which is undocumented and may change without notice.
- Prices are not included on purpose. The model order is a fixed assumption (haiku cheapest, fable most expensive).

## License

MIT, see [LICENSE](LICENSE).
