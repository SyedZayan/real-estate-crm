import type { FastifyRequest } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../shared/errors.js';
import { verifyToken } from '../shared/token.js';
import type { AuthSessionUser, UserRole } from '../shared/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthSessionUser;
  }
}

export async function requireAuth(request: FastifyRequest): Promise<void> {
  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid Authorization header.');
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyToken(token);
  if (!payload) {
    throw new UnauthorizedError('Invalid or expired session token.');
  }
  if (payload.role === 'pending' || payload.role === 'inactive') {
    throw new ForbiddenError('Account is not active.');
  }
  if(request.server.checkSession)await request.server.checkSession(token,payload.sub,request);
  request.user = {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
    full_name: payload.full_name,
  };
}

export function requireRole(...allowed: UserRole[]) {
  return async function roleGuard(request: FastifyRequest): Promise<void> {
    if (!request.user) {
      throw new UnauthorizedError();
    }
    if (!allowed.includes(request.user.role)) {
      throw new ForbiddenError('Insufficient permissions for this resource.');
    }
  };
}
