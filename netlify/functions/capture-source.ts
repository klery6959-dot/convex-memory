import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase.ts";

type JsonObject = Record<string, unknown>;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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

export default async (request: Request, _context: Context) => {
  if (!["GET", "PATCH"].includes(request.method)) {
    return new Response("Method not allowed.", {
      status: 405,
      headers: { allow: "GET, PATCH" }
    });
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const match = new URL(request.url).pathname.match(/^\/api\/capture\/sources\/([^/]+)\/?$/);
  const sourceId = match?.[1];
  if (!sourceId || !UUID_PATTERN.test(sourceId)) {
    return jsonError("A valid capture source ID is required.", 400);
  }

  const query = new URLSearchParams({
    id: "eq." + sourceId,
    owner_id: "eq." + auth.context.user.id,
    select: SOURCE_FIELDS,
    limit: "1"
  });

  if (request.method === "GET") {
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
    if (!response.ok) return jsonError("Unable to retrieve the capture source.", 502);
    const rows = await response.json() as unknown[];
    if (!rows.length) return jsonError("Capture source not found.", 404);
    return Response.json({ data: rows[0] }, { headers: { "cache-control": "private, no-store" } });
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) return jsonError("Source registry writes are not configured.", 503);

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return jsonError("Unable to read request body.", 400);
  }
  if (new TextEncoder().encode(rawBody).byteLength > 64_000) {
    return jsonError("The source registry request exceeds the 64 KB limit.", 413);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonError("The request body must be valid JSON.", 400);
  }
  if (!isObject(body) || !onlyKeys(body, ["display_name", "adapter_version", "is_enabled", "metadata"])) {
    return jsonError("The source update contains unsupported fields.", 400);
  }

  const patch: JsonObject = {};
  if ("display_name" in body) {
    if (typeof body.display_name !== "string" || body.display_name.trim().length < 1 || body.display_name.length > 120) {
      return jsonError("display_name must contain 1–120 characters.", 400);
    }
    patch.display_name = body.display_name.trim();
  }
  if ("adapter_version" in body) {
    if (body.adapter_version !== null &&
        (typeof body.adapter_version !== "string" || body.adapter_version.length > 64)) {
      return jsonError("adapter_version must be null or a string of at most 64 characters.", 400);
    }
    patch.adapter_version = body.adapter_version;
  }
  if ("is_enabled" in body) {
    if (typeof body.is_enabled !== "boolean") return jsonError("is_enabled must be a boolean.", 400);
    patch.is_enabled = body.is_enabled;
  }
  if ("metadata" in body) {
    if (!validMetadata(body.metadata)) return jsonError("metadata must be a JSON object.", 400);
    if (containsCredentialField(body.metadata)) return jsonError("Do not store credentials or API secrets in source metadata.", 400);
    patch.metadata = body.metadata;
  }
  if (!Object.keys(patch).length) return jsonError("At least one editable source field is required.", 400);
  patch.updated_at = new Date().toISOString();

  query.set("owner_id", "eq." + auth.context.user.id);

  let response: Response;
  try {
    response = await fetch(auth.context.supabaseUrl + "/rest/v1/capture_sources?" + query.toString(), {
      method: "PATCH",
      headers: {
        apikey: serviceRoleKey,
        authorization: "Bearer " + serviceRoleKey,
        "content-type": "application/json",
        accept: "application/json",
        prefer: "return=representation"
      },
      body: JSON.stringify(patch)
    });
  } catch {
    return jsonError("The source registry database request failed.", 503);
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) return jsonError("Unable to update the capture source.", 502);
  const rows = Array.isArray(result) ? result : [];
  if (!rows.length) return jsonError("Capture source not found.", 404);

  return Response.json({ data: rows[0] }, { headers: { "cache-control": "no-store" } });
};

export const config: Config = {
  path: "/api/capture/sources/:id"
};
