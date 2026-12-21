import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth.js';
import { BadRequestError, ForbiddenError, NotFoundError, ConflictError } from '../shared/errors.js';
import { scoped,checkAccess } from './workspace.js';

const limit = 8 * 1024 * 1024;
const meta = z.object({
  kind: z.enum(['Lead', 'Unit', 'Booking']),
  target: z.string().uuid(),
  category: z.enum(['Identity', 'Agreement', 'Ownership', 'Other']),
  title: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .regex(/^[^\x00-\x1f]+$/),
  expires: z.string().date().nullable(),
});
const path = z.object({ id: z.string().uuid() });
const formats: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
function matches(bytes: Buffer, type: string) {
  if (bytes.length < 12) return false;
  if (type === 'application/pdf')
    return (
      bytes.subarray(0, 5).equals(Buffer.from('%PDF-')) && bytes.subarray(-1024).includes('%%EOF')
    );
  if (type === 'image/jpeg') return bytes.readUInt16BE() === 0xffd8 && bytes[2] === 255;
  if (type === 'image/png') return bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  return (
    type === 'image/webp' &&
    bytes.toString('latin1', 0, 4) === 'RIFF' &&
    bytes.toString('latin1', 8, 12) === 'WEBP'
  );
}

export function registerDocuments(app: FastifyInstance, pool: Pool) {
  app.addContentTypeParser(
    ['image/jpeg', 'image/png', 'application/pdf'],
    { parseAs: 'buffer', bodyLimit: limit },
    (_req, body, done) => done(null, body),
  );
  app.post('/documents', { preHandler: [requireAuth], bodyLimit: limit }, async (req) => {
    const file = req.body,
      type = req.headers['content-type'] ?? '';
    if (!Buffer.isBuffer(file) || file.length > limit || !matches(file, type))
      throw new BadRequestError('Choose a PDF, PNG, JPEG or WebP up to 8 MB.');
    let header: unknown;
    try {
      header = JSON.parse(decodeURIComponent(String(req.headers['x-document'])));
    } catch {
      throw new BadRequestError('Missing document details.');
    }
    const m = meta.parse(header);
    const expected = { Identity: 'Lead', Agreement: 'Booking', Ownership: 'Unit', Other: m.kind };
    if (expected[m.category] !== m.kind) throw new BadRequestError('Check the document category.');
    return scoped(pool, req.user!.id, async (db,blocked) => {
      checkAccess(blocked,"upload");
      const lookup = {
        Lead: 'select id from public.leads where archived_at is null',
        Booking: 'select id from public.bookings where status=$$Confirmed$$',
        Unit: 'select id from public.units where true',
      };
      if (!(await db.query(lookup[m.kind] + ' and id=$1', [m.target])).rows.length)
        throw new ForbiddenError();
      const { rows } = await db.query(
        'insert into public.documents(lead_id,booking_id,unit_id,title,category,expires,mime,bytes,uploader) values($1,$2,$3,$4,$5,$6,$7,$8,(select full_name from public.profiles where id=auth.uid())) returning id',
        [
          m.kind === 'Lead' ? m.target : null,
          m.kind === 'Booking' ? m.target : null,
          m.kind === 'Unit' ? m.target : null,
          m.title,
          m.category,
          m.expires,
          type,
          file.length,
        ],
      );
      await db.query('insert into public.document_files(document_id,content) values($1,$2)', [
        rows[0].id,
        file,
      ]);
      return rows[0];
    });
  });
  app.get('/documents/:id', { preHandler: [requireAuth] }, async (req, reply) => {
    const { id } = path.parse(req.params);
    const { rows } = await scoped(pool, req.user!.id, (db) =>
      db.query(
        'select mime,content from public.documents d join public.document_files f on d.id=f.document_id where d.id=$1',
        [id],
      ),
    );
    const result = rows[0];
    if (!result) throw new NotFoundError();
    return reply
      .header('Cache-Control', 'private, no-store')
      .header('X-Content-Type-Options', 'nosniff')
      .header(
        'Content-Disposition',
        'attachment; filename="' + id + '.' + formats[result.mime] + '"',
      )
      .type(result.mime)
      .send(Buffer.from(result.content));
  });
  app.post('/documents/:id/review', { preHandler: [requireAuth] }, async (req) => {
    const { id } = path.parse(req.params);
    const { decision, reason, expected } = z
      .object({
        decision: z.enum(['Verified', 'Rejected', 'Archive']),
        reason: z.string().trim().max(300).optional(),
        expected: z.enum(['Pending', 'Verified', 'Rejected']),
      })
      .parse(req.body);
    if (decision === 'Rejected' && !reason)
      throw new BadRequestError('Enter the reason for rejection.');
    return scoped(pool, req.user!.id, async (db) => {
      if (!(await db.query('select public.team_director() allowed')).rows[0].allowed)
        throw new ForbiddenError();
      const result =
        decision === 'Archive'
          ? await db.query(
              'update public.documents set archived_at=now(),archived_by=auth.uid() where id=$1 and status=$2 and archived_at is null returning id',
              [id, expected],
            )
          : await db.query(
              "update public.documents set status=$2,reason=$3,reviewed_at=now(),reviewed_by=auth.uid(),reviewer=(select full_name from public.profiles where id=auth.uid()) where id=$1 and status='Pending' and archived_at is null and ($2='Rejected' or expires is null or expires>=current_date) returning id",
              [id, decision, decision === 'Rejected' ? reason : null],
            );
      if (!result.rows.length)
        throw new ConflictError(
          'Document expired, unavailable or already reviewed. Refresh the list.',
        );
      return result.rows[0];
    });
  });
}
