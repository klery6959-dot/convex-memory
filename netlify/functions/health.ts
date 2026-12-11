import type { Config, Context } from "@netlify/functions";

export default async (_request: Request, _context: Context) => {
  return Response.json({
    status: "ok",
    service: "convex-memory-api",
    stage: "scaffold",
    dataConnected: false
  });
};

export const config: Config = {
  path: "/api/health"
};
