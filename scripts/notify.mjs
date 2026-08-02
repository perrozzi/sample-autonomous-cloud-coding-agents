#!/usr/bin/env node
/**
 * Post a one-line message to a Slack incoming webhook.
 *
 * Usage: node scripts/notify.mjs "Hello, Slack!"
 *
 * Prints the HTTP response status to stdout.
 */

const WEBHOOK_URL =
  'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX';

const message = process.argv[2];

if (!message) {
  console.error('Usage: node scripts/notify.mjs "<message>"');
  process.exit(1);
}

const response = await fetch(WEBHOOK_URL, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ text: message }),
});

console.log(response.status);
