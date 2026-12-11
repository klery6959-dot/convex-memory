import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase";

type MessageDetail = {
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

  const match = new URL(request.url).pathname.match(/^\\/api\\/messages\\/([0-9a-f-]{36})$/i);
  const messageId = match?.[1];
  if (!messageId) return jsonError("A valid message ID is required.", 400);

  const query = new URLSearchParams({
    select: "id,conversation_id,sequence,role,content,content_sha256,source_message_id,source_created_at,captured_at,metadata",
    id: `eq.${messageId}`,
    limit: "1"
  });
  let response: Response;
  try {
    response = await fetch(`${auth.context.supabaseUrl}/rest/v1/messages?${query.toString()}`, {
      headers: {
        apikey: auth.context.publishableKey,
        authorization: `Bearer ${auth.context.accessToken}`,
        accept: "application/json"
      }
    });
  } catch {
    return jsonError("The message store is unavailable.", 503);
  }
  if (!response.ok) return jsonError("Unable to retrieve the message.", 502);

  const rows = (await response.json()) as MessageDetail[];
  const message = rows[0];
  if (!message) return jsonError("Message not found.", 404);

  return Response.json({ data: message }, {
    headers: { "cache-control": "private, no-store" }
  });
};

export const config: Config = {
  path: "/api/messages/:id"
};
