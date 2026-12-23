/** Small helpers shared by every HTTP route. */
import { AppError } from './errors';
import { describe } from './mcp';

export function errorResponse(error: unknown): Response {
  return Response.json({ error: describe(error) }, { status: error instanceof AppError ? error.status : 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError('INVALID_INPUT', 'The request body is not valid JSON.');
  }
}

export function bearerToken(request: Request): string | null {
  return /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')?.[1] ?? null;
}
