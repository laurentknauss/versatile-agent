import { auth } from '@clerk/nextjs/server';

export const privateHeaders = { 'Cache-Control': 'private, no-store' };
export function apiError(error: string, status: number) {
  return Response.json({ error }, { status, headers: privateHeaders });
}

/** Check the cookie-backed session before parsing a body or performing any I/O. */
export async function apiSession(req: Request) {
  const origin = req.headers.get('origin');
  const url = new URL(req.url);
  // Next may normalize 127.0.0.1 to localhost in req.url. Use the actual
  // request Host, not browser-supplied forwarding headers, for same-origin checks.
  const expectedOrigin = `${url.protocol}//${req.headers.get('host') ?? url.host}`;
  if (origin && origin !== expectedOrigin) return apiError('Origine non autorisée.', 403);
  const session = await auth();
  if (!session.isAuthenticated || !session.userId) return apiError('Connexion requise.', 401);
  const expectedAccount = req.headers.get('x-chat-account');
  if (expectedAccount && expectedAccount !== session.userId)
    return apiError('Le compte actif a changé.', 409);
  return session;
}
