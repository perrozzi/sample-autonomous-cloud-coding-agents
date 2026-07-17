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
 * Browser-side authentication helpers using direct fetch calls to the Cognito
 * REST API (no SDK dependency).
 *
 * Tokens are stored in sessionStorage so they survive page refreshes within
 * the tab but are cleared when the tab is closed.  We store three keys:
 *   abca_id_token        — Cognito ID token (sent as Authorization bearer)
 *   abca_refresh_token   — Cognito refresh token
 *   abca_token_expiry    — ISO-8601 expiry of the ID token
 */

const ID_TOKEN_KEY = "abca_id_token";
const REFRESH_TOKEN_KEY = "abca_refresh_token";
const EXPIRY_KEY = "abca_token_expiry";
/** Refresh 5 minutes before the token actually expires. */
const REFRESH_BUFFER_MS = 5 * 60 * 1000;

export interface TokenSet {
  idToken: string;
  refreshToken: string;
  /** ISO-8601 expiry time of the ID token */
  expiry: string;
}

// ── Storage helpers ──────────────────────────────────────────────────────────

export function saveTokens(tokens: TokenSet): void {
  sessionStorage.setItem(ID_TOKEN_KEY, tokens.idToken);
  sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refreshToken);
  sessionStorage.setItem(EXPIRY_KEY, tokens.expiry);
}

export function clearTokens(): void {
  sessionStorage.removeItem(ID_TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(EXPIRY_KEY);
}

export function loadTokens(): TokenSet | null {
  const idToken = sessionStorage.getItem(ID_TOKEN_KEY);
  const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY);
  const expiry = sessionStorage.getItem(EXPIRY_KEY);
  if (!idToken || !refreshToken || !expiry) return null;
  return { idToken, refreshToken, expiry };
}

export function isTokenExpired(expiry: string): boolean {
  return Date.now() >= new Date(expiry).getTime() - REFRESH_BUFFER_MS;
}

// ── Cognito USER_PASSWORD_AUTH via the REST API (no SDK needed in browser) ──

/**
 * Signs in against the Cognito User Pool using USER_PASSWORD_AUTH.
 * Returns the token set on success, throws a descriptive Error on failure.
 *
 * Note: the Cognito InitiateAuth REST API only requires the ClientId, not the
 * User Pool ID, so that parameter is intentionally absent.
 */
export async function signIn(
  clientId: string,
  region: string,
  email: string,
  password: string,
): Promise<TokenSet> {
  const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "USER_PASSWORD_AUTH",
      ClientId: clientId,
      AuthParameters: {
        USERNAME: email,
        PASSWORD: password,
      },
    }),
  });

  if (!response.ok) {
    const err = (await response.json().catch(() => ({}))) as {
      message?: string;
      __type?: string;
    };
    const code = err.__type ?? "AuthError";
    const msg = err.message ?? "Sign-in failed.";
    // Surface friendly messages for the most common errors.
    if (
      code === "NotAuthorizedException" ||
      code === "UserNotFoundException"
    ) {
      throw new Error("Incorrect email or password.");
    }
    if (code === "UserNotConfirmedException") {
      throw new Error("Your account has not been confirmed.");
    }
    throw new Error(`${code}: ${msg}`);
  }

  const data = (await response.json()) as {
    AuthenticationResult?: {
      IdToken?: string;
      RefreshToken?: string;
      ExpiresIn?: number;
    };
  };

  const auth = data.AuthenticationResult;
  if (!auth?.IdToken || !auth.RefreshToken || !auth.ExpiresIn) {
    throw new Error("Unexpected authentication response from Cognito.");
  }

  const expiry = new Date(Date.now() + auth.ExpiresIn * 1000).toISOString();
  const tokens: TokenSet = {
    idToken: auth.IdToken,
    refreshToken: auth.RefreshToken,
    expiry,
  };
  saveTokens(tokens);
  return tokens;
}

/**
 * Refreshes the ID token using the stored refresh token.
 * Updates sessionStorage and returns the new ID token.
 * Throws if no refresh token is found.
 */
export async function refreshTokens(
  clientId: string,
  region: string,
): Promise<string> {
  const stored = loadTokens();
  if (!stored) throw new Error("No credentials to refresh — please sign in again.");

  const endpoint = `https://cognito-idp.${region}.amazonaws.com/`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService.InitiateAuth",
    },
    body: JSON.stringify({
      AuthFlow: "REFRESH_TOKEN_AUTH",
      ClientId: clientId,
      AuthParameters: {
        REFRESH_TOKEN: stored.refreshToken,
      },
    }),
  });

  if (!response.ok) {
    clearTokens();
    throw new Error("Session expired. Please sign in again.");
  }

  const data = (await response.json()) as {
    AuthenticationResult?: {
      IdToken?: string;
      ExpiresIn?: number;
    };
  };

  const auth = data.AuthenticationResult;
  if (!auth?.IdToken || !auth.ExpiresIn) {
    clearTokens();
    throw new Error("Unexpected refresh response. Please sign in again.");
  }

  const expiry = new Date(Date.now() + auth.ExpiresIn * 1000).toISOString();
  saveTokens({ ...stored, idToken: auth.IdToken, expiry });
  return auth.IdToken;
}

/**
 * Returns a valid ID token, refreshing it automatically if needed.
 * Redirects to /sign-in by clearing storage and throwing when refresh fails.
 */
export async function getValidIdToken(
  clientId: string,
  region: string,
): Promise<string> {
  const stored = loadTokens();
  if (!stored) throw new Error("Not signed in.");
  if (!isTokenExpired(stored.expiry)) return stored.idToken;
  return refreshTokens(clientId, region);
}
