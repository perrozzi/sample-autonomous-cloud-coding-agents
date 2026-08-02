#!/usr/bin/env node
/**
 * Print the body of a GitHub pull request to stdout.
 *
 * Usage: node scripts/pr-body.mjs <pr-number>
 *
 * Requires the GitHub CLI (`gh`) to be installed and authenticated.
 * The script shells out to `gh api` to fetch the PR body from the
 * repository that owns the current working directory.
 *
 * Example:
 *   node scripts/pr-body.mjs 42
 */

import { execFileSync } from 'node:child_process';

const [, , prNumber] = process.argv;

if (!prNumber) {
  console.error('Usage: node scripts/pr-body.mjs <pr-number>');
  process.exit(1);
}

const raw = execFileSync(
  'gh',
  ['api', `repos/{owner}/{repo}/pulls/${prNumber}`, '--jq', '.body'],
  { encoding: 'utf8' },
);

process.stdout.write(raw);
