import { getDb } from '@/lib/db';
import { CORS, handleMcp } from '@/lib/mcp-http';

const handler = (request: Request) => handleMcp(getDb(), request);
export { handler as DELETE, handler as GET, handler as POST };

export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
