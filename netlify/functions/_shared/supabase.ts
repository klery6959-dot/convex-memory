export type SupabaseIdentity = {
  id: string;
  email?: string;
};

export type AuthenticatedRequest = {
  accessToken: string;
  user: SupabaseIdentity;
  supabaseUrl: string;
  publishableKey: string;
};

export function jsonError(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export async function authenticateRequest(request: Request): Promise<
  | { ok: true; context: AuthenticatedRequest }
  | { ok: false; response: Response }
> {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
  const publishableKey =
    process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY;
  const authorization = request.headers.get("authorization");
  const match = authorization?.match(/^Bearer\s+(.+)$/i);

  if (!supabaseUrl || !publishableKey) {
    return { ok: false, response: jsonError("Supabase is not configured.", 503) };
  }
  if (!match?.[1]) {
    return { ok: false, response: jsonError("Authentication is required.", 401) };
  }

  let userResponse: Response;
  try {
    userResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        apikey: publishableKey,
        authorization: `Bearer ${match[1]}`
      }
    });
  } catch {
    return { ok: false, response: jsonError("Authentication service is unavailable.", 503) };
  }

  if (!userResponse.ok) {
    return { ok: false, response: jsonError("The supplied session is invalid or expired.", 401) };
  }

  const user = (await userResponse.json()) as SupabaseIdentity;
  if (!user.id) {
    return { ok: false, response: jsonError("The authentication response was invalid.", 401) };
  }

  return {
    ok: true,
    context: {
      accessToken: match[1],
      user,
      supabaseUrl,
      publishableKey
    }
  };
}

type ConversationCursor = {
  ownerId: string;
  snapshotAt: string;
  lastUpdatedAt: string;
  lastId: string;
  expiresAt: number;
};

function encodeBase64Url(value: Uint8Array): string {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodeBase64Url(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const decoded = atob(padded);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) {
    bytes[index] = decoded.charCodeAt(index);
  }
  return bytes;
}

async function cursorKey(): Promise<CryptoKey | null> {
  const secret = process.env.CURSOR_SIGNING_SECRET;
  if (!secret || secret.length < 32) return null;
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function createConversationCursor(
  value: ConversationCursor
): Promise<string | null> {
  const key = await cursorKey();
  if (!key) return null;
  const payload = encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${encodeBase64Url(new Uint8Array(signature))}`;
}

export async function readConversationCursor(
  token: string,
  ownerId: string
): Promise<ConversationCursor | null> {
  try {
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra) return null;
    const key = await cursorKey();
    if (!key) return null;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      decodeBase64Url(signature),
      new TextEncoder().encode(payload)
    );
    if (!valid) return null;
    const value = JSON.parse(new TextDecoder().decode(decodeBase64Url(payload))) as ConversationCursor;
    if (
      value.ownerId !== ownerId ||
      !value.snapshotAt ||
      !value.lastUpdatedAt ||
      !value.lastId ||
      !Number.isFinite(value.expiresAt) ||
      value.expiresAt < Date.now()
    ) return null;
    return value;
  } catch {
    return null;
  }
}
