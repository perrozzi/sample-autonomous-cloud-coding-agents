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

/**
 * Typed browser API client for the ABCA /v1/ REST API.
 *
 * This is intentionally a small subset — just enough to prove the auth wiring
 * by listing tasks.  Additional methods will be added in later PRs.
 */

import { getValidIdToken } from "./auth";

// ── Shared types (subset of cli/src/types.ts) ────────────────────────────────

export type TaskStatusType =
  | "PENDING_UPLOADS"
  | "SUBMITTED"
  | "HYDRATING"
  | "RUNNING"
  | "AWAITING_APPROVAL"
  | "FINALIZING"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "TIMED_OUT";

export interface TaskSummary {
  readonly task_id: string;
  readonly status: TaskStatusType;
  readonly repo: string | null;
  readonly branch_name: string;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ListTasksResponse {
  readonly data: TaskSummary[];
  readonly pagination: {
    readonly next_token: string | null;
    readonly has_more: boolean;
  };
}

// ── Client ────────────────────────────────────────────────────────────────────

export class ApiClient {
  private readonly apiUrl: string;
  private readonly clientId: string;
  private readonly region: string;

  constructor(apiUrl: string, clientId: string, region: string) {
    // Normalise: ensure trailing slash
    this.apiUrl = apiUrl.endsWith("/") ? apiUrl : `${apiUrl}/`;
    this.clientId = clientId;
    this.region = region;
  }

  private async fetchWithAuth<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const idToken = await getValidIdToken(this.clientId, this.region);

    const response = await fetch(`${this.apiUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        Authorization: idToken,
        ...(options.headers ?? {}),
      },
    });

    if (response.status === 401 || response.status === 403) {
      throw new Error("Unauthorized. Please sign in again.");
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw new Error(`API error ${response.status}: ${body}`);
    }

    return response.json() as Promise<T>;
  }

  /** GET /tasks — returns the first page of tasks for the authenticated user. */
  async listTasks(limit = 50): Promise<ListTasksResponse> {
    return this.fetchWithAuth<ListTasksResponse>(`tasks?limit=${limit}`);
  }
}
