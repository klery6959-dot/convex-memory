import type { Config, Context } from "@netlify/functions";
import { authenticateRequest, jsonError } from "./_shared/supabase";

type SearchIndexRow = {
  message_id: string;
  conversation_id: string;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  sequence: number;
  role: string;
  content: string;
  captured_at: string;
};

export default async (request: Request, _context: Context) => {
  if (request.method !== "GET") {
    return jsonError("Method not allowed.", 405);
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const term = new URL(request.url).searchParams.get("q")?.trim();
  if (!term || term.length < 2) {
    return jsonError("Search query must contain at least 2 characters.", 400);
  }
  if (term.length > 200) {
    return jsonError("Search query must not exceed 200 characters.", 400);
  }

  const indexQuery = new URLSearchParams({
    select: "message_id,conversation_id",
    search_vector: `wfts.${term}`,
    limit: "51"
  });

  let indexResponse: Response;
  try {
    indexResponse = await fetch(
      `${auth.context.supabaseUrl}/rest/v1/message_search?${indexQuery.toString()}`,
      {
        headers: {
          apikey: auth.context.publishableKey,
          authorization: `Bearer ${auth.context.accessToken}`,
          accept: "application/json"
        }
      }
    );
  } catch {
    return jsonError("The search service is unavailable.", 503);
  }

  if (!indexResponse.ok) {
    return jsonError("Unable to search the archive. Check Data API exposure and database migration status.", 502);
  }

  const indexRows = (await indexResponse.json()) as SearchIndexRow[];
  const hasMore = indexRows.length > 50;
  const matches = indexRows.slice(0, 50);

  if (matches.length === 0) {
    return Response.json({
      query: term,
      data: [],
      page: { limit: 50, hasMore: false }
    }, { headers: { "cache-control": "private, no-store" } });
  }

  const ids = matches.map((row) => row.message_id);
  const messageQuery = new URLSearchParams({
    select: "id,conversation_id,sequence,role,content,captured_at",
    id: `in.(${ids.join(",")})`,
    limit: "50"
  });

  let messageResponse: Response;
  try {
    messageResponse = await fetch(
      `${auth.context.supabaseUrl}/rest/v1/messages?${messageQuery.toString()}`,
      {
        headers: {
          apikey: auth.context.publishableKey,
          authorization: `Bearer ${auth.context.accessToken}`,
          accept: "application/json"
        }
      }
    );
  } catch {
    return jsonError("The message store is unavailable.", 503);
  }

  if (!messageResponse.ok) {
    return jsonError("Search matched records but message retrieval failed.", 502);
  }

  const messages = (await messageResponse.json()) as MessageRow[];
  const byId = new Map(messages.map((message) => [message.id, message]));
  const ordered = matches
    .map((match) => byId.get(match.message_id))
    .filter((message): message is MessageRow => Boolean(message));

  return Response.json({
    query: term,
    data: ordered,
    page: { limit: 50, hasMore }
  }, { headers: { "cache-control": "private, no-store" } });
};

export const config: Config = {
  path: "/api/search"
};
