---
name: grade-subagents
description: Use after a subagent has finished and its result was reviewed, to record a grade (A-D) for that run, and before choosing a model for a new subagent, to look up the cheapest model that has done that kind of task well.
---

# Grade subagents

The CLI is `bin/subagent-scorecard.js` in the plugin root, which is two
directories above this skill's base directory. Run it with `node`.

## Before choosing a model for a subagent

Run `node <plugin-root>/bin/subagent-scorecard.js report` and read the
Recommendation line for the task's category (review, test, fix, refactor,
research, search, docs, implement, other). Use that model. If it says "not
enough data", pick as usual and grade the result.

## After reviewing a subagent's result

1. `node <plugin-root>/bin/subagent-scorecard.js list --ungraded --since 1d`
2. `node <plugin-root>/bin/subagent-scorecard.js grade <id> <A-D> "<short reason>"`

If the detected category is wrong, add `--category <name>`.

## Rubric

- A: used as is.
- B: needed one or two small fixes.
- C: needed substantial rework.
- D: unusable, or the work was redone.

Grade what the result needed, not how hard the task was.
