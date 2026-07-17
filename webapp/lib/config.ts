/**
 *  MIT No Attribution
 *
 *  Copyright Amazon.com, Inc. or its affiliates. All Rights Reserved.
 *
 *  Permission is hereby granted, free of charge, to any person obtaining a copy of
 *  the Software without restriction, including without limitation the rights to
 *  use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
 *  the Software, and to permit persons to whom the Software is furnished to do so.
 *
 *  THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *  IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *  FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *  AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *  LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *  OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *  SOFTWARE.
 */

/**
 * Runtime configuration sourced from environment variables.
 *
 * Required variables (set by the CDK WebappConstruct at deploy time, or via
 * a local .env.local for development):
 *
 *   NEXT_PUBLIC_USER_POOL_ID    — Cognito User Pool ID (e.g. us-east-1_xxxxxx)
 *   NEXT_PUBLIC_APP_CLIENT_ID   — Cognito App Client ID
 *   NEXT_PUBLIC_AWS_REGION      — AWS region (e.g. us-east-1)
 *   NEXT_PUBLIC_API_URL         — Base URL of the /v1/ REST API (including trailing slash)
 */

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. ` +
        `Set it in .env.local (dev) or via the CDK WebappConstruct environment config (prod).`,
    );
  }
  return value;
}

export interface AppConfig {
  readonly userPoolId: string;
  readonly appClientId: string;
  readonly awsRegion: string;
  /** REST API base URL, already including /v1/ stage, e.g. https://xxx.execute-api.us-east-1.amazonaws.com/v1/ */
  readonly apiUrl: string;
}

/** Returns the application configuration.  Throws if any required env var is missing. */
export function getConfig(): AppConfig {
  return {
    userPoolId: requireEnv("NEXT_PUBLIC_USER_POOL_ID"),
    appClientId: requireEnv("NEXT_PUBLIC_APP_CLIENT_ID"),
    awsRegion: requireEnv("NEXT_PUBLIC_AWS_REGION"),
    apiUrl: requireEnv("NEXT_PUBLIC_API_URL"),
  };
}
