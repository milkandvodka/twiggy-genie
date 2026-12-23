import { getDb } from '@/lib/db';
import { handleEvalToken } from '@/lib/mcp-http';

export const POST = (request: Request) => handleEvalToken(getDb(), request);
