#!/usr/bin/env node
import { run, UsageError } from '../src/cli.js';

try {
  run(process.argv.slice(2));
} catch (e) {
  if (process.env.DEBUG === '1') console.error(e);
  else console.error(`subagent-scorecard: ${e.message}`);
  process.exitCode = e instanceof UsageError ? 2 : 1;
}
