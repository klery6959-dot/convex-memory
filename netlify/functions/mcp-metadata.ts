import type { Config, Context } from "@netlify/functions";

function metadata(request: Request): Response {
  const supabaseUrl = process.env.SUPABASE_URL?.replace(/\/$/, "");
  if (!supabaseUrl) {
    return Response.json({ error: "MCP authorization is not configured." }, { status: 503 });
  }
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

export default async (request: Request, _context: Context) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET, OPTIONS",
      "access-control-allow-headers": "content-type"
    } });
  }
  if (request.method !== "GET") {
    return new Response("Method not allowed.", { status: 405, headers: { allow: "GET, OPTIONS" } });
  }
  return metadata(request);
};

export const config: Config = {
  path: "/.well-known/oauth-protected-resource/mcp"
};
