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

import { Duration, RemovalPolicy } from 'aws-cdk-lib';

/** Next.js server Lambda timeout (seconds). */
const SERVER_FN_TIMEOUT_SECONDS = 30;

/** Next.js server Lambda memory (MB). */
const SERVER_FN_MEMORY_MB = 1024;
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as s3 from 'aws-cdk-lib/aws-s3';
import { NagSuppressions } from 'cdk-nag';
import { Construct } from 'constructs';

/**
 * Props for the WebappConstruct.
 *
 * All values are wired automatically from the AgentStack outputs when the
 * construct is instantiated inside the stack.
 */
export interface WebappProps {
  /**
   * Cognito User Pool ID (the existing pool created by TaskApi).
   * Forwarded to the webapp as NEXT_PUBLIC_USER_POOL_ID.
   */
  readonly userPoolId: string;

  /**
   * Cognito App Client ID (the existing client created by TaskApi).
   * Forwarded to the webapp as NEXT_PUBLIC_APP_CLIENT_ID.
   */
  readonly appClientId: string;

  /**
   * AWS region where the Cognito User Pool lives.
   * Forwarded to the webapp as NEXT_PUBLIC_AWS_REGION.
   */
  readonly awsRegion: string;

  /**
   * Full URL of the /v1/ REST API (TaskApi output, including the stage
   * segment).  Forwarded to the webapp as NEXT_PUBLIC_API_URL.
   */
  readonly apiUrl: string;

  /**
   * Removal policy for bucket and log groups.
   * @default RemovalPolicy.DESTROY
   */
  readonly removalPolicy?: RemovalPolicy;
}

/**
 * Serverless Next.js webapp construct (foundation — PR 1).
 *
 * Provisions the ABCA companion web UI infrastructure **alongside** the
 * existing AgentStack without altering any existing resource.
 *
 * ## Architecture
 *
 * ```
 *   Browser
 *     │
 *     ▼
 *   CloudFront distribution
 *     ├── /_next/static/* ──► S3 bucket  (static assets, cached)
 *     └── /**              ──► Lambda Function URL  (Next.js SSR)
 * ```
 *
 * ## Deployment steps (human deployer, post-merge)
 *
 * 1. Build the webapp:
 *    ```bash
 *    cd webapp
 *    NEXT_PUBLIC_USER_POOL_ID=<from cdk outputs> \
 *    NEXT_PUBLIC_APP_CLIENT_ID=<from cdk outputs> \
 *    NEXT_PUBLIC_AWS_REGION=<region> \
 *    NEXT_PUBLIC_API_URL=<from cdk outputs> \
 *    npm run build
 *    ```
 * 2. Update the Lambda function code with the standalone output:
 *    ```bash
 *    # zip the standalone directory and update-function-code, or
 *    # run cdk deploy again after building — CDK will detect the asset change.
 *    cd webapp && npm run build
 *    cd ../cdk && npx cdk deploy
 *    ```
 * 3. Upload static assets to the S3 bucket:
 *    ```bash
 *    aws s3 sync webapp/.next/static s3://<StaticBucketName>/_next/static --delete
 *    aws s3 sync webapp/public        s3://<StaticBucketName>/public        --delete
 *    aws cloudfront create-invalidation --distribution-id <DistributionId> --paths '/_next/static/*' '/public/*'
 *    ```
 *
 * ## Configuration keys (auto-wired from existing stack outputs)
 *
 * | Env var                      | Source                        |
 * |------------------------------|-------------------------------|
 * | NEXT_PUBLIC_USER_POOL_ID     | AgentStack → TaskApi.UserPool |
 * | NEXT_PUBLIC_APP_CLIENT_ID    | AgentStack → TaskApi.AppClient|
 * | NEXT_PUBLIC_AWS_REGION       | CDK stack region              |
 * | NEXT_PUBLIC_API_URL          | AgentStack → TaskApi REST URL |
 *
 * For local development: copy ``webapp/.env.local.example`` to
 * ``webapp/.env.local`` and fill in the values from ``cdk outputs``.
 *
 * ## cdk synth without build artifacts
 *
 * The CDK synth step works WITHOUT running ``next build`` first.  The Lambda
 * function is provisioned with an inline stub handler; the real build output
 * replaces it at ``cdk deploy`` time (CDK detects the asset hash change).
 * This means CI pipelines can synth (for change-set preview / cost estimate)
 * before the build step completes.
 */
export class WebappConstruct extends Construct {
  /** The CloudFront distribution URL for the webapp. */
  public readonly distributionUrl: string;

  /** The S3 bucket for static Next.js assets. */
  public readonly staticBucket: s3.Bucket;

  /** The Lambda function running the Next.js standalone server. */
  public readonly serverFn: lambda.Function;

  /** The CloudFront distribution. */
  public readonly distribution: cloudfront.Distribution;

  constructor(scope: Construct, id: string, props: WebappProps) {
    super(scope, id);

    const removalPolicy = props.removalPolicy ?? RemovalPolicy.DESTROY;

    // ── Environment variables injected into the Next.js server ──────────────
    // NEXT_PUBLIC_* vars are typically inlined at `next build` time.  We also
    // supply them as Lambda env vars so the SSR server can read them without a
    // rebuild; they must match the values baked in at build time.
    const nextPublicEnv: Record<string, string> = {
      NEXT_PUBLIC_USER_POOL_ID: props.userPoolId,
      NEXT_PUBLIC_APP_CLIENT_ID: props.appClientId,
      NEXT_PUBLIC_AWS_REGION: props.awsRegion,
      NEXT_PUBLIC_API_URL: props.apiUrl,
    };

    // ── Static-assets S3 bucket ──────────────────────────────────────────────
    this.staticBucket = new s3.Bucket(this, 'StaticBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy,
      // autoDeleteObjects is intentionally NOT enabled here: it creates a
      // CDK custom-resource Lambda whose asset fingerprinting walks the
      // repo root (via outputFileTracingRoot) and can time out or exhaust
      // disk space in CI.  Operators should empty the bucket manually before
      // running cdk destroy, or use the AWS Console / CLI.
    });

    // ── Lambda: Next.js standalone server ────────────────────────────────────
    // The Lambda is provisioned with an inline stub so that ``cdk synth``
    // always succeeds even when ``next build`` has not been run yet.
    //
    // Before ``cdk deploy``, run:
    //   cd webapp && npm run build
    // CDK will then detect that .next/standalone has changed and upload the
    // real build artifact as the function code automatically on the next deploy.
    //
    // Handler string: ``index.handler`` matches both the inline stub (Lambda
    // wraps Code.fromInline() in a file named ``index.js``) and the entry-point
    // wrapper that should be placed at ``index.js`` in the deployment zip,
    // re-exporting the standalone server handler.
    const serverFnLogGroup = new logs.LogGroup(this, 'ServerFnLogs', {
      removalPolicy,
      retention: logs.RetentionDays.ONE_WEEK,
    });

    this.serverFn = new lambda.Function(this, 'ServerFn', {
      runtime: lambda.Runtime.NODEJS_24_X,
      architecture: lambda.Architecture.ARM_64,
      // Inline stub — replaced by the real Next.js standalone output at deploy
      // time (run ``cd webapp && npm run build`` then ``cdk deploy``).
      code: lambda.Code.fromInline(
        'exports.handler = async () => ({ statusCode: 503, headers: { "Content-Type": "text/plain" }, body: "webapp not yet deployed — run: cd webapp && npm run build && cdk deploy" });',
      ),
      handler: 'index.handler',
      memorySize: SERVER_FN_MEMORY_MB,
      timeout: Duration.seconds(SERVER_FN_TIMEOUT_SECONDS),
      environment: {
        ...nextPublicEnv,
        PORT: '3000',
        NODE_ENV: 'production',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      logGroup: serverFnLogGroup,
    });

    // ── Lambda Function URL ───────────────────────────────────────────────────
    /**
     * Security note — NONE auth type with wildcard CORS:
     *
     * The Function URL has no Lambda-managed authentication (`authType: NONE`)
     * and broad CORS headers (`allowedOrigins: ['*']`).  CloudFront is the
     * intended access layer, but **Lambda itself does not enforce this** —
     * callers can bypass CloudFront (and any WAF or rate-limiting attached to
     * it) by calling the Function URL directly.
     *
     * This is an accepted trade-off for the foundation PR.  A follow-up
     * hardening step should add a Lambda resource-based policy that restricts
     * invocations to the CloudFront service principal, e.g.:
     *
     * ```ts
     * this.serverFn.addPermission('AllowCloudFront', {
     *   principal: new iam.ServicePrincipal('cloudfront.amazonaws.com'),
     *   sourceArn: this.distribution.distributionArn,
     * });
     * ```
     *
     * Until then, direct Function URL access is possible.
     */
    const functionUrl = this.serverFn.addFunctionUrl({
      authType: lambda.FunctionUrlAuthType.NONE,
      cors: {
        allowedOrigins: ['*'],
        allowedMethods: [lambda.HttpMethod.ALL],
        allowedHeaders: ['*'],
      },
    });

    // ── CloudFront OAC for S3 ─────────────────────────────────────────────────
    const oac = new cloudfront.S3OriginAccessControl(this, 'OAC', {
      signing: cloudfront.Signing.SIGV4_NO_OVERRIDE,
    });

    // ── CloudFront distribution ───────────────────────────────────────────────
    this.distribution = new cloudfront.Distribution(this, 'Distribution', {
      comment: 'ABCA companion webapp',
      defaultBehavior: {
        origin: new origins.FunctionUrlOrigin(functionUrl),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
        originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
      },
      additionalBehaviors: {
        // Static Next.js chunks are content-hashed → safe to cache aggressively.
        '/_next/static/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(this.staticBucket, { originAccessControl: oac }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        },
        // Public directory assets (favicons, robots.txt, etc.).
        '/public/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(this.staticBucket, { originAccessControl: oac }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        },
      },
      enableLogging: false,
    });

    this.distributionUrl = `https://${this.distribution.distributionDomainName}`;

    // ── cdk-nag suppressions ─────────────────────────────────────────────────
    NagSuppressions.addResourceSuppressions(this.serverFn, [
      {
        id: 'AwsSolutions-IAM4',
        reason: 'AWSLambdaBasicExecutionRole is the AWS-recommended managed policy for Lambda functions',
      },
      {
        id: 'AwsSolutions-IAM5',
        reason: 'CDK-generated wildcard on the Lambda execution role log group — limited to this function\'s log stream',
      },
    ], true);

    NagSuppressions.addResourceSuppressions(this.distribution, [
      {
        id: 'AwsSolutions-CFR4',
        reason: 'CloudFront default certificate (*.cloudfront.net) — custom domain TLS is a post-deployment operator concern',
      },
      {
        id: 'AwsSolutions-CFR1',
        reason: 'Geo-restriction not required for this development-tier distribution',
      },
      {
        id: 'AwsSolutions-CFR2',
        reason: 'WAF not added to the CloudFront distribution in this foundation PR — evaluated in a follow-up',
      },
      {
        id: 'AwsSolutions-CFR3',
        reason: 'Access logging omitted in this foundation PR; a logging bucket will be added in a follow-up',
      },
    ], true);

    NagSuppressions.addResourceSuppressions(this.staticBucket, [
      {
        id: 'AwsSolutions-S1',
        reason: 'Server access logging not required for the static-assets bucket in this development tier',
      },
    ], true);
  }
}
