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

"use client";

import { useEffect, useState } from "react";
import { ApiClient } from "@/lib/api-client";
import { clearTokens } from "@/lib/auth";
import { useRouter } from "next/navigation";

/**
 * Calls GET /v1/tasks after sign-in and shows the returned task count.
 * This component exists to validate that the API wiring + Cognito auth
 * work end-to-end; richer task views will be added in later PRs.
 */
export default function TasksSummary() {
  const router = useRouter();
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "";
    const clientId = process.env.NEXT_PUBLIC_APP_CLIENT_ID ?? "";
    const region = process.env.NEXT_PUBLIC_AWS_REGION ?? "";

    const client = new ApiClient(apiUrl, clientId, region);

    client
      .listTasks()
      .then((resp) => {
        setCount(resp.tasks.length);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : "Unknown error";
        if (msg.includes("Unauthorized")) {
          clearTokens();
          router.replace("/sign-in");
          return;
        }
        setError(msg);
      })
      .finally(() => setLoading(false));
  }, [router]);

  if (loading) {
    return <p className="text-sm text-gray-400">Loading tasks…</p>;
  }

  if (error) {
    return (
      <p className="text-sm text-red-600" role="alert">
        Could not load tasks: {error}
      </p>
    );
  }

  return (
    <div className="flex items-baseline gap-2">
      <span className="text-4xl font-bold tabular-nums">{count ?? 0}</span>
      <span className="text-sm text-gray-500">
        task{count !== 1 ? "s" : ""} found
      </span>
    </div>
  );
}
