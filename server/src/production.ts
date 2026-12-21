import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { createHmac } from 'node:crypto';
import { env } from './config/env.js';

export function validateRuntime() {
  if (env.NODE_ENV !== 'production') return;
  let origin: URL;
  try {
    origin = new URL(env.CORS_ORIGIN);
  } catch {
    throw Error('Set the HTTPS application origin.');
  }
  if (origin.protocol !== 'https:' || origin.origin !== env.CORS_ORIGIN)
    throw Error('CORS_ORIGIN must be exactly one HTTPS origin without a trailing slash.');
  const db = new URL(env.DATABASE_URL!);
  if (db.search || db.hash || !db.username || !db.password || !/^postgres(ql)?:$/.test(db.protocol))
    throw Error('Use a direct PostgreSQL URL with no query parameters.');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(db.hostname) && !env.DATABASE_SSL)
    throw Error('External PostgreSQL requires verified TLS.');
  if (process.env.PROVISION_DATABASE_URL || process.env.BACKUP_KEY || process.env.DIRECTOR_PASSWORD)
    throw Error('Remove maintenance secrets from the API environment.');
  if (process.env.USE_PREPARED_OFFICES !== '1')
    throw Error('Production requires pre-installed offices.');
  if (!process.env.RESEND_API_KEY?.trim() || !process.env.MAIL_FROM?.includes('@'))
    throw Error('Configure transactional email delivery before starting production.');
}

export async function verifyDirectory(db: Pool) {
  const result =
    await db.query(`select r.rolsuper or r.rolcreatedb or r.rolcreaterole or r.rolbypassrls
    or exists(select 1 from pg_roles other where (other.rolsuper or other.rolcreatedb or other.rolcreaterole or other.rolbypassrls)
    and pg_has_role(current_user,other.oid,'MEMBER')) as unsafe,
    pg_has_role(current_user,'anon','MEMBER') and pg_has_role(current_user,'authenticated','MEMBER') as roles,
    exists(select 1 from platform_access where code='main') as ready
    from pg_roles r where rolname=current_user`);
  const row = result.rows[0];
  if (!row?.ready || !row.roles || row.unsafe)
    throw Error('Check directory schema and runtime database role privileges.');
}

// The browser retains a session-specific proof. Only the matching HttpOnly cookie
// contains a usable server token. Each office and each surface has its own cookie.
function scope(req: FastifyRequest) {
  const route = req.routeOptions.url?.replace(/^\/api\/v1(?:\/w\/:branch)?/, '') ?? '';
  const office = (req.params as { branch?: string } | undefined)?.branch ?? 'main';
  const area = route.startsWith('/platform')
    ? 'owner'
    : route.startsWith('/portal/') && route !== '/portal/manage'
      ? 'customer'
      : 'staff';
  const name = '__Host-nest-' + area + '-' + office;
  const duration = area === 'owner' ? 1800 : area === 'customer' ? 604800 : 43200;
  return { route, name, duration };
}
const proof = (name: string, token: string) =>
  createHmac('sha256', env.JWT_SECRET)
    .update('browser:' + name + ':' + token)
    .digest('base64url');

export function protectBrowser(api: FastifyInstance, origin: string) {
  api.addHook('onRequest', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('X-Content-Type-Options', 'nosniff');
    if (
      (req.headers.origin && req.headers.origin !== origin) ||
      (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && req.headers.origin !== origin)
    )
      return reply.code(403).send({ error: 'Use the configured application origin.' });
    const { name } = scope(req);
    const token = req.headers.cookie
      ?.split(/;\s*/)
      .find((p) => p.startsWith(name + '='))
      ?.slice(name.length + 1);
    const provided = req.headers.authorization;
    delete req.headers.authorization;
    if (token && provided === 'Bearer ' + proof(name, token))
      req.headers.authorization = 'Bearer ' + token;
  });
  api.addHook('preSerialization', async (req, reply, payload) => {
    if (reply.statusCode >= 300 || !payload || typeof payload !== 'object') return payload;
    const { name, route, duration } = scope(req);
    const login = ['/auth/login', '/portal/activate', '/platform/login'].includes(route);
    const clear = ['/auth/logout', '/auth/password', '/portal/logout', '/platform/logout'].includes(
      route,
    );
    if (!login && !clear) return payload;
    const token = login ? (payload as { token: string }).token : '';
    if (login && (!token || !/^[A-Za-z0-9._-]+$/.test(token)))
      throw Error('Invalid session response');
    reply.header(
      'Set-Cookie',
      name +
        '=' +
        token +
        '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' +
        (clear ? 0 : duration),
    );
    return login ? { ...payload, token: proof(name, token) } : payload;
  });
}
