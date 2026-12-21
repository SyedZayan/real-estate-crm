// Run as an independent maintenance process from the server directory.
import 'dotenv/config';
import { Pool } from 'pg';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile, readFile, stat, open } from 'node:fs/promises';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';

const key = Buffer.from(process.env.BACKUP_KEY ?? '', 'base64');
if (key.length !== 32 || !process.env.BACKUP_DIR)
  throw Error('Configure BACKUP_DIR and a separate 32-byte base64 BACKUP_KEY.');
const base = resolve(process.env.BACKUP_DIR);
const aad = (folder, name) => Buffer.from(basename(folder) + '/' + name);
async function archive(folder, name, command, args, extra = {}) {
  const path = join(folder, name);
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(folder, name));
  await writeFile(path, iv, { mode: 0o600, flag: 'wx' });
  const child = spawn(command, args, {
    windowsHide: true,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      TEMP: process.env.TEMP,
      ...extra,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  try {
    const [[status]] = await Promise.all([
      once(child, 'close'),
      pipeline(child.stdout, cipher, createWriteStream(path, { flags: 'a' })),
    ]);
    if (status !== 0) throw Error('Backup command failed');
    await writeFile(path, cipher.getAuthTag(), { flag: 'a' });
    await decode(folder, name);
  } finally {
    if (child.exitCode === null) child.kill();
  }
}
async function decode(folder, name, destination) {
  const path = join(folder, name);
  const size = (await stat(path)).size;
  if (size <= 28) throw Error('Empty backup');
  const f = await open(path);
  const iv = Buffer.alloc(12),
    tag = Buffer.alloc(16);
  try {
    await f.read(iv, 0, 12, 0);
    await f.read(tag, 0, 16, size - 16);
  } finally {
    await f.close();
  }
  const cipher = createDecipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(folder, name));
  cipher.setAuthTag(tag);
  await pipeline(
    createReadStream(path, { start: 12, end: size - 17 }),
    cipher,
    destination
      ? createWriteStream(join(destination, name.slice(0, -4)), { flags: 'wx', mode: 0o600 })
      : new Writable({
          write(b, e, next) {
            next();
          },
        }),
  );
}
async function backup() {
  const url = new URL(process.env.DATABASE_URL);
  const db = new Pool({
    connectionString: url.href,
    max: 1,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
  });
  try {
    const folder = join(base, new Date().toISOString().replace(/:/g, '-'));
    await mkdir(base, { recursive: true, mode: 0o700 });
    await mkdir(folder, { mode: 0o700 });
    const names = [];
    const offices = (
      await db.query(
        'select database_id from crm_branches union select database_id from crm_office_pool order by database_id',
      )
    ).rows;
    for (const { database_id: id } of offices) {
      const database = id
        ? 'nest_' + id.replaceAll('-', '')
        : decodeURIComponent(url.pathname.slice(1));
      const name = (id || 'main') + '.dump.enc';
      await archive(
        folder,
        name,
        process.env.PG_DUMP || 'pg_dump',
        [
          '--format=custom',
          '--no-password',
          '--lock-wait-timeout=5s',
          '--exclude-table-data=crm_sessions',
          '--exclude-table-data=platform_sessions',
          '--exclude-table-data=platform_locks',
          '--exclude-table-data=account_links',
          '--exclude-table-data=crm_challenges',
          '--exclude-table-data=crm_throttle',
        ],
        {
          PGHOST: url.hostname,
          PGPORT: url.port || '5432',
          PGUSER: decodeURIComponent(url.username),
          PGPASSWORD: decodeURIComponent(url.password),
          PGDATABASE: database,
          PGSSLMODE: process.env.DATABASE_SSL === 'true' ? 'verify-full' : 'disable',
        },
      );
      names.push(name);
    }
    if (existsSync('uploads')) {
      await archive(folder, 'uploads.tar.enc', 'tar', ['-cf', '-', 'uploads']);
      names.push('uploads.tar.enc');
    }
    const after = (
      await db.query(
        'select database_id from crm_branches union select database_id from crm_office_pool order by database_id',
      )
    ).rows;
    if (JSON.stringify(after) !== JSON.stringify(offices))
      throw Error('Directory changed. Retry backup.');
    await writeFile(join(folder, 'complete.json'), JSON.stringify(names));
    console.log('Verified encrypted backup', folder);
  } finally {
    await db.end();
  }
}
if (process.argv[2] === 'extract') {
  const folder = resolve(process.argv[3]),
    out = resolve(process.argv[4]);
  const names = JSON.parse(await readFile(join(folder, 'complete.json'), 'utf8'));
  for (const name of names) {
    if (!/^(?:uploads\.tar|(?:main|[a-f0-9-]{36})\.dump)\.enc$/.test(name))
      throw Error('Invalid archive');
    await decode(folder, name);
  }
  await mkdir(out, { mode: 0o700 });
  for (const name of names) await decode(folder, name, out);
} else if (process.argv[2] === 'daily') {
  for (;;) {
    try {
      await backup();
    } catch {
      console.error('Backup failed. Check storage and database access.');
    }
    await sleep(86400000);
  }
} else await backup();
