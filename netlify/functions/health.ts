import type { Config, Context } from "@netlify/functions";

export default async (_request: Request, _context: Context) => {
  const supabaseConfigured = Boolean(
    process.env.SUPABASE_URL &&
    (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY)
  );
  const cursorSigningConfigured = Boolean(
    process.env.CURSOR_SIGNING_SECRET &&
    process.env.CURSOR_SIGNING_SECRET.length >= 32
  );

  return Response.json({
    status: "ok",
    service: "convex-memory-api",
    stage: "foundation",
    supabaseConfigured,
    cursorSigningConfigured,
    dataConnected: false
  });
};

export const config: Config = {
  path: "/api/health"
};
