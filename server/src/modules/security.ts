import { createHmac, randomInt, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TOTP, Secret } from 'otpauth';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { env } from '../config/env.js';
import { AppError, BadRequestError, UnauthorizedError, ForbiddenError } from '../shared/errors.js';
import { branchContext } from '../shared/branch.js';
import { requireAuth } from '../middleware/auth.js';
import { withTransaction } from '../shared/pg.js';
import { verifyPassword, hashPassword } from './auth/auth.memory.js';
declare module 'fastify' {
  interface FastifyInstance {
    checkSession?: (token: string, user: string, req: FastifyRequest) => Promise<void>;
  }
}
const office = () => branchContext.getStore()?.code ?? 'main';
const hash = (s: string) =>
  createHmac('sha256', env.JWT_SECRET)
    .update('security:' + s)
    .digest('hex');
const key = Buffer.from(hash('factor-key'), 'hex');
export function encrypt(secret: string, user: string) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(office() + user));
  return Buffer.concat([iv, cipher.update(secret), cipher.final(), cipher.getAuthTag()]).toString(
    'base64',
  );
}
export function decrypt(value: string, user: string) {
  const bytes = Buffer.from(value, 'base64'),
    cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(office() + user));
  cipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([cipher.update(bytes.subarray(12, -16)), cipher.final()]).toString();
}
const bearer = (req: FastifyRequest) => hash(req.headers.authorization!.slice(7).trim());
const email = z.string().trim().email().max(254).toLowerCase();
const purpose = z.enum(['company', 'staff', 'reset']);
const target = (address: string, kind: string) =>
  hash(JSON.stringify([office(), kind, address.toLowerCase()]));
export type Delivery = (address: string, kind: string, code: string) => Promise<void>;
const deliver: Delivery = async (address, kind, code) => {
  const text =
    'NestCRM ' +
    kind +
    ' verification for ' +
    office() +
    '. Your code is ' +
    code +
    '. It expires in 10 minutes. Do not share it.';
  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + process.env.RESEND_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: process.env.MAIL_FROM,
        to: [address],
        subject: 'Your NestCRM verification code',
        text,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new AppError(503, 'Email delivery failed. Try again later.');
  } else if (env.NODE_ENV === 'development') {
    const folder = join(homedir(), '.nestcrm', 'outbox');
    await mkdir(folder, { recursive: true, mode: 0o700 });
    await writeFile(join(folder, hash(address) + '.txt'), address + '\n' + text, { mode: 0o600 });
  } else throw new AppError(503, 'Email delivery is unavailable.');
};
export function security(root: Pool, pool: Pool, api: FastifyInstance, send: Delivery = deliver) {
  const log = async (db: Pool | PoolClient, id: string, event: string) =>
    db.query('insert into crm_security_events(office,actor,event) values($1,$2,$3)', [
      office(),
      id,
      event,
    ]);
  async function limit(bucket: string, max: number) {
    const r = await root.query(
      `insert into crm_throttle values($1,1,now()+interval '10 minutes') on conflict(bucket) do update set hits=case when crm_throttle.expires<=now() then 1 else crm_throttle.hits+1 end,expires=case when crm_throttle.expires<=now() then excluded.expires else crm_throttle.expires end returning hits`,
      [hash(bucket)],
    );
    if (r.rows[0].hits > max)
      throw new AppError(429, 'Too many attempts. Try again in ten minutes.');
  }
  api.decorate('checkSession', async (token: string, user: string, req: FastifyRequest) => {
    const result = await root.query(
      'select x.* from crm_sessions join crm_memberships using(office,actor) join platform_access x on x.code=office where digest=$1 and office=$2 and actor=$3 and expires>now() and enabled',
      [hash(token), office(), user],
    );
    if (!result.rows.length) throw new UnauthorizedError('Session expired. Sign in again.');
    await api.subscription(req, result.rows[0]);
  });
  const verify = async (address: string, kind: string, code?: string) => {
    const id = target(address, kind);
    if (!code) throw new BadRequestError('Enter your email verification code.');
    const used = await root.query(
      'delete from crm_challenges where target=$1 and digest=$2 and expires>now() and attempts<5 returning target',
      [id, hash(id + code)],
    );
    if (!used.rows.length) {
      await root.query('update crm_challenges set attempts=attempts+1 where target=$1', [id]);
      throw new BadRequestError('Code expired or incorrect. Request a fresh code.');
    }
  };
  async function sendCode(req: FastifyRequest, data: { email: string; purpose: string }) {
    await limit('mail:' + req.ip, 20);
    await limit('to:' + office() + data.email, 5);
    const id = target(data.email, data.purpose),
      code = String(randomInt(10000000, 100000000));
    await root.query(
      "insert into crm_challenges values($1,$2,now()+interval '10 minutes',0) on conflict(target) do update set digest=excluded.digest,expires=excluded.expires,attempts=0",
      [id, hash(id + code)],
    );
    await send(data.email, data.purpose, code);
  }
  api.post('/auth/code', { bodyLimit: 1024 }, async (req) => {
    const data = z.object({ email, purpose }).parse(req.body);
    if (
      env.NODE_ENV === 'production' &&
      data.purpose === 'company' &&
      process.env.PUBLIC_REGISTRATION !== '1'
    )
      throw new ForbiddenError('Company registration is currently closed.');
    await sendCode(req, data);
    return {
      local: send === deliver && !process.env.RESEND_API_KEY && env.NODE_ENV === 'development',
    };
  });
  async function factor(db: PoolClient, id: string, value: string | undefined, enroll = false) {
    const row = (
      await db.query(
        'select *,valid_until>now() fresh from crm_memberships where office=$1 and actor=$2 for update',
        [office(), id],
      )
    ).rows[0];
    if (!row?.enabled) throw new ForbiddenError('Membership disabled.');
    if (enroll && (!row.pending || !row.fresh || row.factor))
      throw new BadRequestError('Restart setup.');
    if (!enroll && !row.factor) return;
    if (!value)
      throw new AppError(403, 'Enter your authenticator or recovery code.', 'MFA_REQUIRED');
    if (!enroll && row.recovery === hash(value)) {
      await db.query('update crm_memberships set recovery=null where office=$1 and actor=$2', [
        office(),
        id,
      ]);
      await log(db, id, 'Recovery code used');
      return true;
    }
    const otp = new TOTP({
      secret: Secret.fromBase32(decrypt(enroll ? row.pending : row.factor, id)),
    });
    const timestamp = Date.now(),
      delta = otp.validate({ token: value, timestamp, window: 1 });
    const step = Math.floor(timestamp / 30000) + (delta ?? 0);
    if (delta === null || step <= Number(row.last_step))
      throw new AppError(403, 'Invalid or already used authenticator code.', 'MFA_REQUIRED');
    await db.query('update crm_memberships set last_step=$3 where office=$1 and actor=$2', [
      office(),
      id,
      step,
    ]);
  }
  const revoke = async (id: string) =>
    root.query('delete from crm_sessions where office=$1 and actor=$2', [office(), id]);
  api.get('/auth/security', { preHandler: [requireAuth] }, async (req) => {
    const args = [office(), req.user!.id];
    const { rows } = await root.query(
      'select factor is not null as mfa,(select count(*)::int from crm_sessions where office=$1 and actor=$2 and expires>now()) sessions from crm_memberships where office=$1 and actor=$2',
      args,
    );
    const events = await root.query(
      'select event,recorded_at from crm_security_events where office=$1 and actor=$2 order by id desc limit 6',
      args,
    );
    return {
      ...rows[0],
      recovered: (
        await root.query('select recovered from crm_sessions where digest=$1', [bearer(req)])
      ).rows[0]?.recovered,
      events: events.rows,
    };
  });
  api.post('/auth/security', { preHandler: [requireAuth] }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store');
    const id = req.user!.id,
      { action, password, code } = z
        .object({
          action: z.enum(['begin', 'enable', 'disable', 'others']),
          password: z.string().max(128).optional(),
          code: z.string().max(64).optional(),
        })
        .parse(req.body);
    await limit('manage:' + id, 15);
    if (action === 'others') {
      await root.query('delete from crm_sessions where office=$1 and actor=$2 and digest<>$3', [
        office(),
        id,
        bearer(req),
      ]);
      await log(root, id, 'Other sessions revoked');
      return { ok: true };
    }
    const credential = (
      await pool.query('select password_hash from node_auth_credentials where user_id=$1', [id])
    ).rows[0];
    if (!password || !credential || !verifyPassword(password, credential.password_hash))
      throw new BadRequestError('Check your current password.');
    if (action === 'begin') {
      const secret = new Secret({ size: 20 }).base32;
      const r = await root.query(
        "update crm_memberships set pending=$3,valid_until=now()+interval '10 minutes' where office=$1 and actor=$2 and factor is null returning actor",
        [office(), id, encrypt(secret, id)],
      );
      if (!r.rows.length) throw new BadRequestError('Already enabled.');
      return { secret };
    }
    return withTransaction(root, async (db) => {
      const enable = action === 'enable';
      const recovered =
        !enable &&
        (
          await db.query(
            'select 1 from crm_sessions where digest=$1 and recovered and actor=$2 and office=$3 and expires>now()',
            [bearer(req), id, office()],
          )
        ).rows.length > 0;
      if (!recovered) await factor(db, id, code, enable);
      await db.query('update crm_sessions set recovered=false where digest=$1', [bearer(req)]);
      const recovery = enable ? randomBytes(15).toString('hex') : null;
      await db.query(
        'update crm_memberships set factor=case when $3 then pending else null end,recovery=$4,pending=null,last_step=case when $3 then last_step else null end where office=$1 and actor=$2',
        [office(), id, enable, recovery ? hash(recovery) : null],
      );
      await db.query('delete from crm_sessions where office=$1 and actor=$2 and digest<>$3', [
        office(),
        id,
        bearer(req),
      ]);
      await log(
        db,
        id,
        enable ? 'Two-step verification enabled' : 'Two-step verification disabled',
      );
      return { recovery };
    });
  });
  api.post('/auth/reset', async (req) => {
    const data = z
      .object({ email, code: z.string().length(8), password: z.string().min(14).max(128) })
      .parse(req.body);
    await verify(data.email, 'reset', data.code);
    const { rows } = await pool.query(
      `with verified as (update auth.users u set email_confirmed_at=coalesce(email_confirmed_at,now()) where lower(u.email)=$1 and
 (exists(select 1 from node_auth_credentials c where c.user_id=u.id) or
 (u.invited_at is not null and exists(select 1 from profiles p where p.id=u.id and p.role='admin'))) returning id)
 insert into node_auth_credentials(user_id,password_hash) select id,$2 from verified
 on conflict(user_id) do update set password_hash=excluded.password_hash,updated_at=now() returning user_id`,
      [data.email, hashPassword(data.password)],
    );
    if (rows.length) {
      await revoke(rows[0].user_id);
      await log(root, rows[0].user_id, 'Password reset');
    }
    return { ok: true };
  });
  return {
    verify,
    revoke,
    async throttle(req: FastifyRequest, address: string) {
      await limit('login:' + req.ip, 80);
      await limit('login:' + office() + address.toLowerCase() + req.ip, 12);
    },
    async start(
      id: string,
      token: string,
      value: string | undefined,
      req: FastifyRequest,
      profile: { role: string; email: string },
    ) {
      const director = env.NODE_ENV === 'production' && profile.role === 'admin';
      let emailVerified = false;
      if (
        director &&
        !(
          await root.query(
            'select 1 from crm_memberships where office=$1 and actor=$2 and factor is not null',
            [office(), id],
          )
        ).rows.length
      ) {
        if (!value) {
          await sendCode(req, { email: profile.email, purpose: 'sign-in' });
          throw new AppError(403, 'Check your email for an eight-digit sign-in code.', 'MFA_EMAIL');
        }
        await verify(profile.email, 'sign-in', value);
        emailVerified = true;
      }
      await withTransaction(root, async (db) => {
        await db.query(
          'insert into crm_memberships(office,actor) values($1,$2) on conflict do nothing',
          [office(), id],
        );
        const recovered = await factor(db, id, value);
        if (
          director &&
          !emailVerified &&
          !(
            await db.query(
              'select 1 from crm_memberships where office=$1 and actor=$2 and factor is not null',
              [office(), id],
            )
          ).rows.length
        )
          throw new UnauthorizedError('Sign in again.');
        await db.query(
          "insert into crm_sessions(digest,office,actor,expires,recovered) values($1,$2,$3,now()+interval '12 hours',$4)",
          [hash(token), office(), id, !!recovered],
        );
        await log(db, id, 'Signed in');
      });
    },
    async logout(req: FastifyRequest) {
      await root.query('delete from crm_sessions where digest=$1', [bearer(req)]);
      await log(root, req.user!.id, 'Signed out');
    },
  };
}
export type Security = ReturnType<typeof security>;
