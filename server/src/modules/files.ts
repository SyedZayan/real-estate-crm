import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { requireAuth } from '../middleware/auth.js';
import { BadRequestError } from '../shared/errors.js';
import {
  uploadsRoot, saveLocalMediaFile,
  readLocalMediaFile,
  signMediaToken,
  verifyMediaToken,
} from '../shared/local-storage.js';
import { scoped } from './workspace.js';
const key = z.string().regex(/^[a-f0-9-]{36}\/[a-f0-9-]{36}\.(webp|mp4|webm)(\.thumb\.webp)?$/);
const keys = z.array(key).max(200);
export function registerFiles(app: FastifyInstance, pool: Pool) {
  app.addContentTypeParser(
    ['image/webp', 'video/mp4', 'video/webm'],
    { parseAs: 'buffer', bodyLimit: 40 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );
  app.put<{ Params: { '*': string } }>(
    '/files/*',
    { preHandler: [requireAuth], bodyLimit: 40 * 1024 * 1024 },
    async (req) => {
      const name = key.parse(req.params['*']);
      if (
        !Buffer.isBuffer(req.body) ||
        !req.body.length ||
        !req.headers['content-type']?.endsWith('/' + name.split('.').pop())
      )
        throw new BadRequestError('Invalid upload');
      const bytes = req.body;
      const type = name.split('.').pop();
      const signature =
        type === 'webp'
          ? bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
          : type === 'mp4'
            ? bytes.toString('ascii', 4, 8) === 'ftyp'
            : bytes.subarray(0, 4).toString('hex') === '1a45dfa3';
      if (!signature) throw new BadRequestError('Unsupported media format');
      await scoped(pool, req.user!.id, async (db) => {
        await db.query("insert into storage.objects(bucket_id,name) values('unit-media',$1)", [
          name,
        ]);
        await saveLocalMediaFile(name, bytes);
      });
      return { ok: true };
    },
  );
  app.post('/files/links', { preHandler: [requireAuth] }, async (req) => {
    const { paths } = z.object({ paths: keys }).parse(req.body);
    const { rows } = await scoped(pool, req.user!.id, (db) =>
      db.query(
        "select name from storage.objects where bucket_id='unit-media' and name=any($1::text[])",
        [paths],
      ),
    );
    const visible = new Set(rows.map((r) => r.name));
    return {
      links: paths.map((k) => (visible.has(k) ? '/files/read/' + signMediaToken(k, 'read') : null)),
    };
  });
  app.post('/files/remove', { preHandler: [requireAuth] }, async (req) => {
    const input = z.object({ keys }).parse(req.body);
    const { rows } = await scoped(pool, req.user!.id, (db) =>
      db.query(
        "delete from storage.objects where bucket_id='unit-media' and name=any($1::text[]) returning name",
        [input.keys],
      ),
    );
    for (const row of rows)
      await unlink(path.resolve(uploadsRoot(), key.parse(row.name))).catch(() => {});
    return { ok: true };
  });
  app.get<{ Params: { token: string } }>('/files/read/:token', async (req, reply) => {
    const name = verifyMediaToken(req.params.token, 'read');
    if (!name || !key.safeParse(name).success) return reply.code(403).send();
    const bytes = await readLocalMediaFile(name);
    if (!bytes) return reply.code(404).send();
    return reply
      .header('X-Content-Type-Options', 'nosniff')
      .header('Cache-Control', 'private, max-age=180')
      .type(
        name.endsWith('webp') ? 'image/webp' : name.endsWith('mp4') ? 'video/mp4' : 'video/webm',
      )
      .send(bytes);
  });
}
