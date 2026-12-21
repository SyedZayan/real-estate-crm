import { randomBytes } from 'node:crypto';
import { Secret } from 'otpauth';
import { z } from 'zod';
import { encrypt } from './modules/security.js';
import { hashPassword } from './modules/auth/auth.memory.js';
import { createPgPool } from './shared/pg.js';
if (!process.stdout.isTTY) throw Error('Run in a private interactive terminal.');
const email = z.string().email().toLowerCase().parse(process.argv[2]);
const password = randomBytes(20).toString('base64url'),
  secret = new Secret({ size: 20 }).base32;
const pool = createPgPool();
try {
  const result = await pool.query(
    'insert into platform_owner(email,password_hash,secret) values($1,$2,$3) on conflict do nothing returning email',
    [email, hashPassword(password), encrypt(secret, 'platform')],
  );
  if (!result.rows.length) throw Error('Owner already exists.');
  console.log(
    'Save these once in your password manager and authenticator. Clear this terminal afterwards.',
  );
  console.log(
    'Platform owner',
    email,
    '\nPassword',
    password,
    '\nTime-based authenticator setup key',
    secret,
  );
} finally {
  await pool.end();
}
