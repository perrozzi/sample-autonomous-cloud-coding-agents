#!/usr/bin/env node
/**
 * Post a one-line message to a Slack incoming webhook.
 *
 * Usage: SLACK_WEBHOOK_URL='https://hooks.slack.com/services/…' node scripts/notify.mjs "Hello, Slack!"
 *
 * Prints the HTTP response status to stdout on success.
 * Exits with code 1 on missing env var, missing message argument, network error, or non-2xx response.
 */

const WEBHOOK_URL = process.env.SLACK_WEBHOOK_URL;
if (!WEBHOOK_URL) {
  console.error('Error: SLACK_WEBHOOK_URL environment variable is not set.');
  process.exit(1);
}

const message = process.argv[2]?.trim();

if (!message) {
  console.error('Usage: node scripts/notify.mjs "<message>"');
  process.exit(1);
}

try {
  const response = await fetch(WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: message }),
  });
  if (!response.ok) {
    const body = await response.text();
    console.error(`Slack webhook error ${response.status}: ${body}`);
    process.exit(1);
  }
  console.log(response.status);
} catch (err) {
  console.error(`Failed to reach Slack webhook: ${err.message}`);
  process.exit(1);
}
