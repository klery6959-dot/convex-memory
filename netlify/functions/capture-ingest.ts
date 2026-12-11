import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase.ts";

type JsonObject = Record<string, unknown>;
type IngestMessage = {
  source_message_id?: string;
  source_created_at?: string;
  role: string;
  content: string;
  metadata?: JsonObject;
  content_sha256?: string;
};
type IngestBody = {
  source_id: string;
  external_event_id: string;
  source_occurred_at?: string;
  event_metadata?: JsonObject;
  source_cursor?: JsonObject;
  conversation: {
    source_conversation_id: string;
    title?: string;
    started_at?: string;
    metadata?: JsonObject;
  };
  messages: IngestMessage[];
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalize(value[key])])
    );
  }
  return value;
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function validIsoDate(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function validMetadata(value: unknown): value is JsonObject {
  return value === undefined || isObject(value);
}

export default async (request: Request, _context: Context) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed.", { status: 405, headers: { allow: "POST" } });
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceRoleKey) return jsonError("Trusted ingestion is not configured.", 503);

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return jsonError("Unable to read request body.", 400);
  }
  if (new TextEncoder().encode(rawBody).byteLength > 1_000_000) {
    return jsonError("The ingestion batch exceeds the 1 MB request limit.", 413);
  }

  let body: IngestBody;
  try {
    body = JSON.parse(rawBody) as IngestBody;
  } catch {
    return jsonError("The request body must be valid JSON.", 400);
  }

  if (!isObject(body) ||
      typeof body.source_id !== "string" || !UUID_PATTERN.test(body.source_id) ||
      typeof body.external_event_id !== "string" || body.external_event_id.length < 1 || body.external_event_id.length > 512 ||
      !isObject(body.conversation) ||
      typeof body.conversation.source_conversation_id !== "string" ||
      body.conversation.source_conversation_id.length < 1 ||
      body.conversation.source_conversation_id.length > 1024 ||
      !Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 100) {
    return jsonError("The ingestion payload is missing required fields or exceeds batch limits.", 400);
  }

  if (!validMetadata(body.event_metadata) ||
      !validMetadata(body.source_cursor) ||
      !validMetadata(body.conversation.metadata)) {
    return jsonError("Metadata and cursor values must be JSON objects.", 400);
  }
  if (body.source_occurred_at !== undefined && !validIsoDate(body.source_occurred_at)) {
    return jsonError("source_occurred_at must be a valid date-time.", 400);
  }
  if (body.conversation.started_at !== undefined && !validIsoDate(body.conversation.started_at)) {
    return jsonError("conversation.started_at must be a valid date-time.", 400);
  }

  const preparedMessages: Array<IngestMessage & { content_sha256: string }> = [];
  for (const message of body.messages) {
    if (!isObject(message) ||
        typeof message.role !== "string" || message.role.length < 1 || message.role.length > 64 ||
        typeof message.content !== "string" ||
        (message.source_message_id !== undefined &&
          (typeof message.source_message_id !== "string" || message.source_message_id.length < 1 || message.source_message_id.length > 1024)) ||
        (message.source_created_at !== undefined && !validIsoDate(message.source_created_at)) ||
        !validMetadata(message.metadata)) {
      return jsonError("Each message must include a role and string content with valid optional metadata.", 400);
    }
    preparedMessages.push({
      ...message,
      content_sha256: await sha256(message.content)
    });
  }

  const canonicalPayload = canonicalize({
    source_id: body.source_id,
    external_event_id: body.external_event_id,
    source_occurred_at: body.source_occurred_at ?? null,
    event_metadata: body.event_metadata ?? {},
    source_cursor: body.source_cursor ?? null,
    conversation: body.conversation,
    messages: preparedMessages
  });
  const payloadSha256 = await sha256(JSON.stringify(canonicalPayload));

  const rpcPayload = {
    p_owner_id: auth.context.user.id,
    p_source_id: body.source_id,
    p_external_event_id: body.external_event_id,
    p_payload_sha256: payloadSha256,
    p_source_occurred_at: body.source_occurred_at ?? null,
    p_event_metadata: body.event_metadata ?? {},
    p_source_cursor: body.source_cursor ?? null,
    p_conversation: body.conversation,
    p_messages: preparedMessages
  };

  let response: Response;
  try {
    response = await fetch(auth.context.supabaseUrl + "/rest/v1/rpc/ingest_capture_batch", {
      method: "POST",
      headers: {
        apikey: serviceRoleKey,
        authorization: "Bearer " + serviceRoleKey,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify(rpcPayload)
    });
  } catch {
    return jsonError("The ingestion database request failed before a response was received.", 503);
  }

  const result = await response.json().catch(() => null) as
    | { code?: string; message?: string; details?: string }
    | { status?: string; event_id?: string; conversation_id?: string; inserted_messages?: number; duplicate_messages?: number }
    | null;

  if (!response.ok) {
    const message = result && "message" in result ? result.message : undefined;
    const code = result && "code" in result ? result.code : undefined;
    if (message === "SOURCE_NOT_FOUND") return jsonError("The capture source does not belong to this account or does not exist.", 404);
    if (message === "SOURCE_DISABLED") return jsonError("This capture source is disabled.", 409);
    if (message === "IDEMPOTENCY_PAYLOAD_CONFLICT" || message === "SOURCE_MESSAGE_PAYLOAD_CONFLICT") {
      return jsonError("The idempotency or source message ID was reused with different content.", 409);
    }
    if (code === "22023") return jsonError("The database rejected the ingestion payload validation.", 400);
    return jsonError("The database rejected the ingestion batch; no partial writes were committed.", 502);
  }

  return Response.json({ data: result }, {
    status: result && "status" in result && result.status === "duplicate" ? 200 : 201,
    headers: { "cache-control": "no-store" }
  });
};

export const config: Config = {
  path: "/api/capture/ingest"
};
