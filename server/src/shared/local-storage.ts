import { branchId } from './branch.js';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';

export const uploadsRoot = () => path.resolve(process.cwd(), 'uploads', branchId());

export interface SignedMediaPayload {
  path: string;
  op: 'upload' | 'read';
  exp: number;
}

export function signMediaToken(
  storagePath: string,
  op: 'upload' | 'read',
  ttlSeconds = 600,
): string {
  const payload: SignedMediaPayload = {
    path: storagePath,
    op,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', env.JWT_SECRET)
    .update(branchId())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyMediaToken(token: string, expectedOp: 'upload' | 'read'): string | null {
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = createHmac('sha256', env.JWT_SECRET)
    .update(branchId())
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as SignedMediaPayload;
    if (payload.op !== expectedOp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    const normalized = path.posix.normalize(payload.path).replace(/^(\.\.(\/|\\|$))+/, '');
    if (!normalized || normalized.startsWith('/')) return null;
    return normalized;
  } catch {
    return null;
  }
}

export async function saveLocalMediaFile(relativePath: string, data: Buffer): Promise<void> {
  const target = path.resolve(uploadsRoot(), relativePath);
  if (!target.startsWith(uploadsRoot() + path.sep)) {
    throw new Error('Invalid storage path.');
  }
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, data);
}

export async function readLocalMediaFile(relativePath: string): Promise<Buffer | null> {
  const target = path.resolve(uploadsRoot(), relativePath);
  if (!target.startsWith(uploadsRoot() + path.sep)) return null;
  try {
    return await readFile(target);
  } catch {
    return null;
  }
}
