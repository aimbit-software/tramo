import { auth } from "@/lib/auth";

// OAuth discovery for AI agents' MCP clients, where they look for it: at the
// root, outside Better Auth's /api/auth. Its OAuth plugins answer these paths
// themselves (the protected resource and authorization server metadata); any
// other path is a 404.
export const GET = (request: Request) => auth.handler(request);
