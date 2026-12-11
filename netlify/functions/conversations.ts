import type { Config, Context } from "@netlify/functions";
import {
  authenticateRequest,
  createConversationCursor,
  jsonError,
  readConversationCursor
} from "./_shared/supabase";

type ConversationRow = {
  id: string;
  title: string | null;
  created_at: string;
  updated_at: string;
  completeness: "complete" | "partial" | "unknown";
  completeness_evidence: Record<string, unknown>;
  started_at: string | null;
  last_message_at: string | null;
};

export default async (request: Request, _context: Context) => {
  if (request.method !== "GET") {
    return jsonError("Method not allowed.", 405);
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  if (!process.env.CURSOR_SIGNING_SECRET || process.env.CURSOR_SIGNING_SECRET.length < 32) {
    return jsonError("Cursor signing is not configured.", 503);
  }

  const url = new URL(request.url);
  const requestedLimit = Number(url.searchParams.get("limit") ?? "50");
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1) {
    return jsonError("The limit must be a positive integer.", 400);
  }
  const limit = Math.min(requestedLimit, 100);
  const cursorToken = url.searchParams.get("cursor");
  const cursor = cursorToken
    ? await readConversationCursor(cursorToken, auth.context.user.id)
    : null;

  if (cursorToken && !cursor) {
    return jsonError("The pagination cursor is invalid or expired.", 400);
  }

  const snapshotAt = cursor?.snapshotAt ?? new Date().toISOString();
  const query = new URLSearchParams({
    select: "id,title,created_at,updated_at,completeness,completeness_evidence,started_at,last_message_at",
    updated_at: `lte.${snapshotAt}`,
    order: "updated_at.desc,id.desc",
    limit: String(limit + 1)
  });

  if (cursor) {
    query.set(
      "or",
      `(updated_at.lt.${cursor.lastUpdatedAt},and(updated_at.eq.${cursor.lastUpdatedAt},id.lt.${cursor.lastId}))`
    );
  }

  let response: Response;
  try {
    response = await fetch(`${auth.context.supabaseUrl}/rest/v1/conversations?${query.toString()}`, {
      headers: {
        apikey: auth.context.publishableKey,
        authorization: `Bearer ${auth.context.accessToken}`,
        accept: "application/json"
      }
    });
  } catch {
    return jsonError("The database API is unavailable.", 503);
  }

  if (!response.ok) {
    return jsonError("Unable to retrieve conversations. Check the Data API exposure and database migration status.", 502);
  }

  const rows = (await response.json()) as ConversationRow[];
  const hasMore = rows.length > limit;
  const data = rows.slice(0, limit);
  let nextCursor: string | null = null;

  if (hasMore && data.length > 0) {
    const last = data[data.length - 1];
    nextCursor = await createConversationCursor({
      ownerId: auth.context.user.id,
      snapshotAt,
      lastUpdatedAt: last.updated_at,
      lastId: last.id,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000
    });
  }

  return Response.json({
    data,
    page: {
      limit,
      hasMore,
      nextCursor,
      snapshotAt
    }
  }, {
    headers: { "cache-control": "private, no-store" }
  });
};

export const config: Config = {
  path: "/api/conversations"
};
