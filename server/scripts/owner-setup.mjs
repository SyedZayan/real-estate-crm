import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import { env } from '../src/config/env.ts';
import { createPgPool, withTransaction } from '../src/shared/pg.ts';
import { hashPassword, verifyAsync } from '../src/modules/auth/auth.memory.ts';
import { decrypt, encrypt } from '../src/modules/security.ts';

async function setup() {
  if (!process.stdin.isTTY || !process.stdout.isTTY)
    throw Error('Use a private interactive terminal.');
  if (env.NODE_ENV !== 'development' || !env.DATABASE_URL ||
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(env.DATABASE_URL).hostname))
    throw Error('First sign-in setup is limited to local development.');

  const recover = process.argv[2] === '--recover';
  if (new URL(env.DATABASE_URL).search) throw Error('Use a direct local database connection.');
  const email = process.argv[recover ? 3 : 2]?.trim().toLowerCase();
  if (!email) throw Error('Provide the platform owner email.');
  const muted = new Writable({ write(_data, _encoding, done) { done(); } });
  const input = createInterface({ input: process.stdin, output: muted, terminal: true, historySize: 0 });
  const controller = new AbortController();
  input.on('SIGINT', () => controller.abort());
  const ask = () => input.question('', { signal: controller.signal });
  const pool = createPgPool();
  let displayed = false;
  try {
    const { rows: [owner] } = await pool.query(
      'select password_hash, secret from platform_owner where email=$1 and step=0', [email],
    );
    if (!owner) throw Error('No owner awaiting first sign-in for this email.');
    let secret, password;
    if (recover) {
      console.log('Local recovery for ' + email + ' replaces the platform password and setup key.');
      process.stdout.write('Type RESET (hidden) and press Enter to prepare new credentials: ');
      if (await ask() !== 'RESET') throw Error('Cancelled. No changes saved.');
      password = randomBytes(20).toString('base64url');
      secret = new Secret({ size: 20 }).base32;
      console.log('\nSave this new platform password privately before verifying the code.\n\n' + password + '\n');
    } else {
      process.stdout.write('Platform owner password (hidden): ');
      const provided = await ask();
      console.log('\nChecking your platform owner password...');
      if (!(await verifyAsync(provided, owner.password_hash)))
        throw Error('Incorrect platform owner password. Use platform:recover if you lost it.');
      secret = decrypt(owner.secret, 'platform');
    }
    const otp = new TOTP({ secret: Secret.fromBase32(secret) });
    displayed = true;
    console.log('In your authenticator, add a time-based account named NestCRM.');
    console.log('Private setup key (do not share)\n\n' + secret + '\n');
    for (;;) {
      process.stdout.write('Enter the six-digit app code (hidden) to verify, or Ctrl+C to cancel: ');
      const token = (await ask()).trim();
      console.log();
      if (!token) continue;
      if (/^\d{6}$/.test(token) && otp.validate({ token, window: 1 }) !== null) break;
      console.log('Code did not match. Check the key and phone clock, then try a fresh code.');
    }
    if (recover) {
      await withTransaction(pool, async (db) => {
        const result = await db.query(
          'update platform_owner set password_hash=$1, secret=$2 where email=$3 and step=0 and password_hash=$4',
          [hashPassword(password), encrypt(secret, 'platform'), email, owner.password_hash],
        );
        if (result.rowCount !== 1) throw Error('Owner changed during setup. No changes saved.');
        await db.query('delete from platform_sessions');
        await db.query("insert into platform_audit(actor,event) values('Local administrator','Owner credentials replaced before first sign-in')");
      });
    }
  } finally {
    input.close();
    if (displayed) console.clear();
    await pool.end();
  }
  if (recover) console.log('New platform credentials saved.');
  console.log('Authenticator verified. Sign in at http://localhost:3000/platform with a fresh code.');
}

setup().catch((error) => {
  console.error(error.name === 'AbortError' ? 'Setup cancelled.' : error.message);
  process.exitCode = 1;
});
