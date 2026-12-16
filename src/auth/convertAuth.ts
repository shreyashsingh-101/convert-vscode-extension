import { profiles } from "./profiles";
import * as vscode from "vscode";
import * as crypto from "crypto";

const REDIRECT_URI =
  "https://shreyashsingh101.github.io/convert-vscode-extension/callback";
const AUTH_URL = "https://app.convert.com/auth/oauth/authorize";
const TOKEN_URL = "https://api.convert.com/api/v2/auth/oauth/token";

class AuthenticationCancelledError extends Error {
  constructor() {
    super("Authentication cancelled");
    this.name = "AuthenticationCancelledError";
  }
}

interface PendingAuthentication {
  promise: Promise<TokenResponse>;
  cancel: () => void;
}

let pendingAuthentication: PendingAuthentication | undefined;

export interface ConvertAccount {
  account_id: number | string;
  name: string;
  projects?: unknown[];
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  expires_at: number;
  scope: {
    mode: string;
    accounts: ConvertAccount[];
  };
}

function generateVerifier(): string {
  return crypto
    .randomBytes(64)
    .toString("base64url")
    .replace(/[^a-zA-Z0-9\-._~]/g, "")
    .substring(0, 64);
}

function generateChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier).digest("base64url");
}

export async function storeToken(
  context: vscode.ExtensionContext,
  token: string,
) {
  await context.secrets.store(profiles.key("accessToken"), token);
}

export async function getToken(
  _context: vscode.ExtensionContext,
): Promise<string | undefined> {
  return profiles.token();
}

export async function storeClientId(
  context: vscode.ExtensionContext,
  clientId: string,
) {
  const trimmed = clientId.trim();

  if (trimmed) {
    await context.secrets.store(profiles.key("clientId"), trimmed);
  } else {
    await context.secrets.delete(profiles.key("clientId"));
  }
}

export async function getClientId(
  context: vscode.ExtensionContext,
): Promise<string | undefined> {
  return context.secrets.get(profiles.key("clientId"));
}

export async function getStoredAccounts(
  context: vscode.ExtensionContext,
): Promise<ConvertAccount[]> {
  const raw = await context.secrets.get(profiles.key("accounts"));
  return raw ? (JSON.parse(raw) as ConvertAccount[]) : [];
}

export async function clearToken(context: vscode.ExtensionContext) {
  await profiles.set("expires", "");
  await context.secrets.delete(profiles.key("accessToken"));
  await context.secrets.delete(profiles.key("accounts"));
}

export async function clearClientId(context: vscode.ExtensionContext) {
  await context.secrets.delete(profiles.key("clientId"));
}

export function isAuthenticationInProgress(): boolean {
  return Boolean(pendingAuthentication);
}

export function cancelAuthentication(): boolean {
  if (!pendingAuthentication) {
    return false;
  }

  pendingAuthentication.cancel();
  return true;
}

export function isAuthenticationCancelledError(error: unknown): boolean {
  return error instanceof AuthenticationCancelledError;
}

// VS Code may deliver the redirect to a different extension host. Only the
// originating host has the verifier and exchanges the code for its profile.
export function registerOAuthCallback(context: vscode.ExtensionContext) {
  context.subscriptions.push(vscode.window.registerUriHandler({
    async handleUri(uri) {
      const params = new URLSearchParams(uri.query);
      const state = params.get("state");
      if (!state || !/^[0-9a-f]{32}$/.test(state)) { return; }
      const key = "convert.login." + state;
      const deadline = Number(await context.secrets.get(key));
      if (deadline <= Date.now() || !Number.isFinite(deadline)) { return; }
      await context.secrets.store(key + ".reply", params.get("code") || "");
    },
  }));
}

export async function authenticate(
  context: vscode.ExtensionContext,
): Promise<TokenResponse> {
  if (pendingAuthentication) {
    return pendingAuthentication.promise;
  }

  const clientId = await getClientId(context);

  if (!clientId) {
    throw new Error("Add client ID first");
  }

  const verifier = generateVerifier();
  const challenge = generateChallenge(verifier);

  const scheme = vscode.env.uriScheme;
  const rawState = crypto.randomBytes(16).toString("hex");
  const state = `${scheme}|${rawState}`;

  const authUri = vscode.Uri.parse(
    `${AUTH_URL}?client_id=${encodeURIComponent(clientId)}` +
      `&response_type=code` +
      `&scope=selected_accounts_projects` +
      `&state=${encodeURIComponent(state)}` +
      `&code_challenge=${challenge}` +
      `&redirect_uri=${encodeURIComponent(REDIRECT_URI)}`,
  );

  const flowKey = "convert.login." + rawState;
  await context.secrets.store(flowKey, String(Date.now() + 300000));
  let cancelPendingAuthentication = () => {};
  const tokenPromise = new Promise<TokenResponse>((resolve, reject) => {
    let settled = false;
    let disposable: vscode.Disposable | undefined;
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (settled) {
        return;
      }

      settled = true;
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
      disposable?.dispose();
      pendingAuthentication = undefined;
    };

    const resolveAuthentication = (token: TokenResponse) => {
      cleanup();
      resolve(token);
    };

    const rejectAuthentication = (error: Error) => {
      cleanup();
      reject(error);
    };

    cancelPendingAuthentication = () => {
      rejectAuthentication(new AuthenticationCancelledError());
    };

    let exchanging = false;
    disposable = context.secrets.onDidChange(async event => {
      if (event.key !== flowKey + ".reply" || exchanging || settled) { return; }
      exchanging = true;
      try {
        const code = await context.secrets.get(event.key);
        if (!code) { throw Error("No authorization code received"); }
        resolveAuthentication(await exchangeCodeForToken(code, verifier, clientId));
      } catch (err) { rejectAuthentication(err instanceof Error ? err : Error(String(err))); }
    });

    void vscode.env.openExternal(authUri).then(
      (opened) => {
        if (opened === false) {
          rejectAuthentication(
            new Error("Unable to open the Convert login page in your browser."),
          );
        }
      },
      (error: unknown) => {
        const authError = error instanceof Error ? error : new Error(String(error));
        rejectAuthentication(authError);
      },
    );

    timeoutHandle = setTimeout(() => {
      rejectAuthentication(new Error("Authentication timed out"));
    }, 5 * 60 * 1000);
  });

  pendingAuthentication = {
    promise: tokenPromise,
    cancel: () => cancelPendingAuthentication(),
  };

  const token = await tokenPromise.finally(async () => {
    await context.secrets.delete(flowKey);
    await context.secrets.delete(flowKey + ".reply");
  });

  await storeToken(context, token.access_token);
  const expires = Number(token.expires_at);
  await profiles.set("expires", expires ? String(expires < 1e12 ? expires * 1000 : expires) : "");
  await profiles.set("apiKey", "");
  await context.secrets.store(profiles.key("accounts"),
    JSON.stringify(token.scope?.accounts ?? []),
  );

  return token;
}

async function exchangeCodeForToken(
  code: string,
  verifier: string,
  clientId: string,
): Promise<TokenResponse> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      grant_type: "authorization_code",
      code,
      client_id: clientId,
      code_verifier: verifier,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Token exchange failed: ${err}`);
  }

  const data = (await response.json()) as TokenResponse;
  if (!data.access_token) {
    throw new Error("No access_token in response");
  }

  return data;
}
