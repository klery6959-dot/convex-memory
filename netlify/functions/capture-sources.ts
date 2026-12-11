import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase.ts";

type JsonObject = Record<string, unknown>;
type AdapterType = "native_api" | "webhook" | "authorized_connector" | "export_import" | "manual";

const ADAPTER_TYPES: AdapterType[] = [
  "native_api",
  "webhook",
  "authorized_connector",
  "export_import",
  "manual"
];

const SOURCE_FIELDS = "id,source_key,adapter_type,adapter_version,display_name,is_enabled,last_received_at,metadata,created_at,updated_at";

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function onlyKeys(value: JsonObject, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function validMetadata(value: unknown): value is JsonObject {
  return value === undefined || isObject(value);
}

function containsCredentialField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsCredentialField);
  if (!isObject(value)) return false;
  return Object.entries(value).some(([key, child]) =>
    /(^|[_-])(password|secret|access[_-]?token|refresh[_-]?token|token|credential|private[_-]?key|api[_-]?key)([_-]|$)/i.test(key) ||
    containsCredentialField(child)
  );
}

async function readJson(request: Request): Promise<unknown | Response> {
  const raw = await request.text();
  if (new TextEncoder().encode(raw).byteLength > 64_000) {
    return jsonError("The source registry request exceeds the 64 KB limit.", 413);
  }
  try {
    return JSON.parse(raw);
  } catch {
    return jsonError("The request body must be valid JSON.", 400);
  }
}

function serviceHeaders(key: string, prefer?: string): HeadersInit {
  return {
    apikey: key,
    authorization: "Bearer " + key,
    "content-type": "application/json",
    accept: "application/json",
    ...(prefer ? { prefer } : {})
  };
}

export default async (request: Request, _context: Context) => {
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { allow: "GET, POST" }
    });
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  if (request.method === "GET") {
    const url = new URL(request.url);
    const requestedLimit = Number(url.searchParams.get("limit") ?? "50");
    if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
      return jsonError("The limit must be a positive integer.", 400);
    }
    const query = new URLSearchParams({
      owner_id: "eq." + auth.context.user.id,
      select: SOURCE_FIELDS,
      order: "created_at.desc,id.desc",
      limit: String(Math.min(requestedLimit, 100))
    });
    const enabled = url.searchParams.get("enabled");
    if (enabled === "true" || enabled === "false") query.set("is_enabled", "eq." + enabled);
    else if (enabled !== null) return jsonError("enabled must be true or false.", 400);

    let response: Response;
    try {
      response = await fetch(auth.context.supabaseUrl + "/rest/v1/capture_sources?" + query.toString(), {
        headers: {
          apikey: auth.context.publishableKey,
          authorization: "Bearer " + auth.context.accessToken,
          accept: "application/json"
        }
      });
    } catch {
      return jsonError("The database API is unavailable.", 503);
    }
    if (!response.ok) {
      return jsonError("Unable to retrieve capture sources. Check Data API exposure and database migration status.", 502);
    }
    const data = await response.json();
    return Response.json({ data }, { headers: { "cache-control": "private, no-store" } });
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) return jsonError("Source registry writes are not configured.", 503);

  let body: unknown;
  try {
    body = await readJson(request);
  } catch {
    return jsonError("Unable to read request body.", 400);
  }
  if (body instanceof Response) return body;
  if (!isObject(body) || !onlyKeys(body, ["source_key", "adapter_type", "adapter_version", "display_name", "metadata"])) {
    return jsonError("The source payload contains unsupported fields.", 400);
  }

  const sourceKey = body.source_key;
  const adapterType = body.adapter_type;
  const displayName = body.display_name;
  const adapterVersion = body.adapter_version;
  const metadata = body.metadata;

  if (typeof sourceKey !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(sourceKey)) {
    return jsonError("source_key must be 1–128 characters and use letters, numbers, dot, underscore, colon, or hyphen.", 400);
  }
  if (typeof adapterType !== "string" || !ADAPTER_TYPES.includes(adapterType as AdapterType)) {
    return jsonError("adapter_type is not supported.", 400);
  }
  if (typeof displayName !== "string" || displayName.trim().length < 1 || displayName.length > 120) {
    return jsonError("display_name must contain 1–120 characters.", 400);
  }
  if (adapterVersion !== undefined &&
      (typeof adapterVersion !== "string" || adapterVersion.length > 64)) {
    return jsonError("adapter_version must be a string of at most 64 characters.", 400);
  }
  if (!validMetadata(metadata)) return jsonError("metadata must be a JSON object.", 400);
  if (containsCredentialField(metadata)) return jsonError("Do not store credentials or API secrets in source metadata.", 400);

  const payload = {
    owner_id: auth.context.user.id,
    source_key: sourceKey,
    adapter_type: adapterType,
    adapter_version: adapterVersion ?? null,
    display_name: displayName.trim(),
    is_enabled: true,
    metadata: metadata ?? {}
  };

  let response: Response;
  try {
    response = await fetch(auth.context.supabaseUrl + "/rest/v1/capture_sources?select=" + encodeURIComponent(SOURCE_FIELDS), {
      method: "POST",
      headers: serviceHeaders(serviceRoleKey, "return=representation"),
      body: JSON.stringify(payload)
    });
  } catch {
    return jsonError("The source registry database request failed.", 503);
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (result && typeof result === "object" && "code" in result && result.code === "23505") {
      return jsonError("A source with this source_key is already registered for this account.", 409);
    }
    return jsonError("Unable to register the capture source.", 502);
  }

  const rows = Array.isArray(result) ? result : [];
  return Response.json({ data: rows[0] ?? null }, {
    status: 201,
    headers: { "cache-control": "no-store" }
  });
};

export const config: Config = {
  path: "/api/capture/sources"
};
