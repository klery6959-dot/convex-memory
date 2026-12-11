import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase";

type ConversationRow = {
  id: string;
  title: string | null;
  completeness: "complete" | "partial" | "unknown";
  completeness_evidence: Record<string, unknown>;
  started_at: string | null;
  last_message_at: string | null;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  sequence: number;
  role: string;
  content: string;
  content_sha256: string;
  source_message_id: string | null;
  source_created_at: string | null;
  captured_at: string;
  metadata: Record<string, unknown>;
};

export default async (request: Request, _context: Context) => {
  if (request.method !== "GET") return jsonError("Method not allowed.", 405);

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const pathname = new URL(request.url).pathname;
  const match = pathname.match(/^\/api\/conversations\/([0-9a-f-]{36})\/messages$/i);
  const conversationId = match?.[1];
  if (!conversationId) return jsonError("A valid conversation ID is required.", 400);

  const params = new URL(request.url).searchParams;
  const requestedLimit = Number(params.get("limit") ?? "100");
  const after = Number(params.get("after") ?? "0");
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    return jsonError("The limit must be a positive integer.", 400);
  }
  if (!Number.isSafeInteger(after) || after < 0) {
    return jsonError("The after sequence must be a non-negative integer.", 400);
  }
  const limit = Math.min(requestedLimit, 100);

  const headers = {
    apikey: auth.context.publishableKey,
    authorization: `Bearer ${auth.context.accessToken}`,
    accept: "application/json"
  };

  let conversationResponse: Response;
  try {
    const conversationQuery = new URLSearchParams({
      select: "id,title,completeness,completeness_evidence,started_at,last_message_at",
      id: `eq.${conversationId}`,
      limit: "1"
    });
    conversationResponse = await fetch(
      `${auth.context.supabaseUrl}/rest/v1/conversations?${conversationQuery.toString()}`,
      { headers }
    );
  } catch {
    return jsonError("The database API is unavailable.", 503);
  }
  if (!conversationResponse.ok) {
    return jsonError("Unable to retrieve the conversation.", 502);
  }

  const conversations = (await conversationResponse.json()) as ConversationRow[];
  const conversation = conversations[0];
  if (!conversation) return jsonError("Conversation not found.", 404);

  const messageQuery = new URLSearchParams({
    select: "id,conversation_id,sequence,role,content,content_sha256,source_message_id,source_created_at,captured_at,metadata",
    conversation_id: `eq.${conversationId}`,
    sequence: `gt.${after}`,
    order: "sequence.asc",
    limit: String(limit + 1)
  });

  let messageResponse: Response;
  try {
    messageResponse = await fetch(
      `${auth.context.supabaseUrl}/rest/v1/messages?${messageQuery.toString()}`,
      { headers }
    );
  } catch {
    return jsonError("The message store is unavailable.", 503);
  }
  if (!messageResponse.ok) {
    return jsonError("Unable to retrieve transcript messages.", 502);
  }

  const rows = (await messageResponse.json()) as MessageRow[];
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit);
  const lastSequence = data.length ? data[data.length - 1].sequence : after;

  return Response.json({
    conversation,
    data,
    page: {
      limit,
      hasMore,
      nextAfter: hasMore ? lastSequence : null
    }
  }, { headers: { "cache-control": "private, no-store" } });
};

export const config: Config = {
  path: "/api/conversations/:id/messages"
};
