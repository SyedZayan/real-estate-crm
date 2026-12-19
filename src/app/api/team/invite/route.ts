import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { createServerSupabaseClient } from '@/lib/supabase/server';

const payload = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  name: z.string().trim().min(1).max(100),
});

export async function POST(request: NextRequest) {
  const problem = (error: string, status: number) => NextResponse.json({ error }, { status });
  if (
    request.headers.get('origin') !== request.nextUrl.origin ||
    !request.headers.get('content-type')?.startsWith('application/json')
  ) {
    return problem('Invalid request origin.', 403);
  }
  const client = await createServerSupabaseClient();
  if (!client || !(await client.auth.getUser()).data.user) return problem('Sign in again.', 401);
  const { data, error } = await client.rpc('team_director');
  if (error || data !== true) return problem('Director access required.', 403);
  const input = payload.safeParse(await request.json().catch(() => null));
  if (!input.success) return problem('Enter a name and valid email address.', 400);
  const secret = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret)
    return problem('Direct email is not configured. Share the registration link instead.', 503);
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, secret, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const result = await admin.auth.admin.inviteUserByEmail(input.data.email, {
    data: { full_name: input.data.name },
  });
  if (result.error) {
    if (result.error.status === 429) return problem('Email limit reached. Try again later.', 429);
    if (result.error.status === 422)
      return problem('Check whether this email is already registered.', 422);
    return problem('Could not send the invitation. Check email delivery settings.', 502);
  }
  return NextResponse.json({ sent: true });
}
