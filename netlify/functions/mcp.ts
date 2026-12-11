import type { Config, Context } from "@netlify/functions";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { authenticateRequest, jsonError } from "./_shared/supabase.ts";

type AuthContext = Extract<Awaited<ReturnType<typeof authenticateRequest>>, { ok: true }>["context"];

const MAX_REQUEST_BYTES = 128_000;
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT = 60;
const requestCounters = new Map<string, { startedAt: number; count: number }>();
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function resourceMetadata(request: Request): Response {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
  if (!supabaseUrl) return jsonError("MCP authorization is not configured.", 503);
  return Response.json({
    resource: new URL("/mcp", request.url).toString(),
    authorization_servers: [supabaseUrl + "/auth/v1"],
    scopes_supported: ["openid", "email", "profile"],
    bearer_methods_supported: ["header"],
    resource_name: "Convex Memory"
  }, {
    headers: {
      "cache-control": "public, max-age=300",
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type"
    }
  });
}

function authChallenge(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  const metadataUrl = new URL("/.well-known/oauth-protected-resource/mcp", request.url).toString();
  headers.set("www-authenticate", `Bearer resource_metadata="${metadataUrl}"`);
  headers.set("cache-control", "no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  const allowed = (process.env.MCP_ALLOWED_ORIGINS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return origin === new URL(request.url).origin || allowed.includes(origin);
}

function withinRateLimit(userId: string): boolean {
  const now = Date.now();
  const current = requestCounters.get(userId);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
    requestCounters.set(userId, { startedAt: now, count: 1 });
    return true;
  }
  current.count += 1;
  if (requestCounters.size > 10_000) {
    for (const [key, value] of requestCounters) {
      if (now - value.startedAt >= RATE_WINDOW_MS) requestCounters.delete(key);
    }
  }
  return current.count <= RATE_LIMIT;
}

async function selectRows<T>(
  auth: AuthContext,
  table: string,
  query: URLSearchParams
): Promise<T[]> {
  const response = await fetch(`${auth.supabaseUrl}/rest/v1/${table}?${query.toString()}`, {
    headers: {
      apikey: auth.publishableKey,
      authorization: `Bearer ${auth.accessToken}`,
      accept: "application/json"
    },
    signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) throw new Error("Archive query failed.");
  return await response.json() as T[];
}

function result(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value) }] };
}

function buildServer(auth: AuthContext): McpServer {
  const server = new McpServer({ name: "convex-memory", version: "1.0.0" });

  server.registerTool("list_conversations", {
    title: "List conversations",
    description: "List this authenticated user's archived conversations. Read-only; results are owner-scoped and paginated.",
    inputSchema: {
      limit: z.number().int().min(1).max(50).optional(),
      offset: z.number().int().min(0).max(5000).optional()
    }
  }, async ({ limit = 25, offset = 0 }) => {
    try {
      const query = new URLSearchParams({
        select: "id,title,created_at,updated_at,completeness,started_at,last_message_at",
        owner_id: `eq.${auth.user.id}`,
        order: "updated_at.desc,id.desc",
        limit: String(limit + 1),
        offset: String(offset)
      });
      const rows = await selectRows<Record<string, unknown>>(auth, "conversations", query);
      return result({ data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
    } catch {
      return { ...result({ error: "Unable to retrieve conversations." }), isError: true };
    }
  });

  server.registerTool("get_conversation", {
    title: "Get conversation",
    description: "Retrieve one of this authenticated user's conversations and a bounded page of original messages. Read-only.",
    inputSchema: {
      conversation_id: z.string().uuid(),
      after: z.number().int().min(0).optional(),
      limit: z.number().int().min(1).max(50).optional()
    }
  }, async ({ conversation_id, after = 0, limit = 25 }) => {
    try {
      const conversationQuery = new URLSearchParams({
        select: "id,title,created_at,updated_at,completeness,completeness_evidence,started_at,last_message_at",
        id: `eq.${conversation_id}`,
        owner_id: `eq.${auth.user.id}`,
        limit: "1"
      });
      const conversations = await selectRows<Record<string, unknown>>(auth, "conversations", conversationQuery);
      if (conversations.length === 0) return result({ error: "Conversation not found." });
      const messageQuery = new URLSearchParams({
        select: "id,conversation_id,sequence,role,content,captured_at,content_sha256,source_message_id,source_created_at,metadata",
        conversation_id: `eq.${conversation_id}`,
        sequence: `gt.${after}`,
        order: "sequence.asc",
        limit: String(limit + 1)
      });
      const rows = await selectRows<Record<string, unknown>>(auth, "messages", messageQuery);
      const hasMore = rows.length > limit;
      const messages = rows.slice(0, limit);
      return result({
        conversation: conversations[0],
        messages,
        page: { limit, after, hasMore, nextAfter: hasMore && messages.length ? messages[messages.length - 1].sequence : null }
      });
    } catch {
      return { ...result({ error: "Unable to retrieve the conversation." }), isError: true };
    }
  });

  server.registerTool("search_messages", {
    title: "Search messages",
    description: "Search this authenticated user's indexed archive. Returns bounded original message matches; read-only.",
    inputSchema: {
      query: z.string().trim().min(2).max(200),
      limit: z.number().int().min(1).max(25).optional()
    }
  }, async ({ query: term, limit = 10 }) => {
    try {
      const indexQuery = new URLSearchParams({
        select: "message_id,conversation_id",
        search_vector: `wfts.${term}`,
        limit: String(limit)
      });
      const matches = await selectRows<Array<{ message_id: string; conversation_id: string }>[number]>(auth, "message_search", indexQuery);
      if (!matches.length) return result({ query: term, data: [] });
      const ids = matches.map((match) => match.message_id);
      const messageQuery = new URLSearchParams({
        select: "id,conversation_id,sequence,role,content,captured_at",
        id: `in.(${ids.join(",")})`,
        limit: String(limit)
      });
      const messages = await selectRows<Record<string, unknown>>(auth, "messages", messageQuery);
      const byId = new Map(messages.map((message) => [message.id, message]));
      return result({ query: term, data: matches.map((match) => byId.get(match.message_id)).filter(Boolean) });
    } catch {
      return { ...result({ error: "Archive search failed." }), isError: true };
    }
  });

  server.registerTool("list_sources", {
    title: "List capture sources",
    description: "List this authenticated user's registered capture sources and enabled status. Read-only.",
    inputSchema: {
      limit: z.number().int().min(1).max(50).optional()
    }
  }, async ({ limit = 25 }) => {
    try {
      const query = new URLSearchParams({
        select: "id,source_key,adapter_type,adapter_version,display_name,is_enabled,last_received_at,created_at,updated_at",
        owner_id: `eq.${auth.user.id}`,
        order: "created_at.desc,id.desc",
        limit: String(limit)
      });
      const data = await selectRows<Record<string, unknown>>(auth, "capture_sources", query);
      return result({ data });
    } catch {
      return { ...result({ error: "Unable to retrieve capture sources." }), isError: true };
    }
  });

  return server;
}

export default async (request: Request, _context: Context) => {
  const pathname = new URL(request.url).pathname;
  if (request.method === "OPTIONS" && pathname.endsWith("/.well-known/oauth-protected-resource/mcp")) {
    return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type"
    } });
  }
  if (request.method === "GET" && pathname.endsWith("/.well-known/oauth-protected-resource/mcp")) {
    return resourceMetadata(request);
  }
  if (request.method !== "POST") {
    return new Response("Method not allowed.", { status: 405, headers: { allow: "POST, GET, OPTIONS" } });
  }
  if (!originAllowed(request)) return jsonError("Origin is not allowed.", 403);

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > MAX_REQUEST_BYTES) return jsonError("MCP request exceeds the size limit.", 413);
  try {
    const body = await request.clone().text();
    if (new TextEncoder().encode(body).byteLength > MAX_REQUEST_BYTES) {
      return jsonError("MCP request exceeds the size limit.", 413);
    }
  } catch {
    return jsonError("Unable to read MCP request.", 400);
  }

  const auth = await authenticateRequest(request);
  if (!auth.ok) return authChallenge(request, auth.response);
  if (!withinRateLimit(auth.context.user.id)) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded." }), {
      status: 429,
      headers: { "content-type": "application/json", "retry-after": "60", "cache-control": "no-store" }
    });
  }

  const server = buildServer(auth.context);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });
  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch {
    return jsonError("MCP request could not be processed.", 400);
  } finally {
    await transport.close().catch(() => undefined);
    await server.close().catch(() => undefined);
  }
};

export const config: Config = { path: "/mcp" };
