import { CORS } from '@/lib/mcp-http';
import { metadata } from '@/lib/oauth';

export const GET = (request: Request) => Response.json(metadata(new URL(request.url).origin).resource, { headers: CORS });
