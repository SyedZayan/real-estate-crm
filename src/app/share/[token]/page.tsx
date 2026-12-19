import { notFound } from 'next/navigation';
import { createClient } from '@/lib/api/database';

import Shortlist from './Shortlist';
export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Property shortlist | NestCRM',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(token)) notFound();

  const db = createClient();
  const { data, error } = await db.rpc('open_share', { key_id: token });
  if (error || !data?.items?.length)
    return (
      <main className="mx-auto max-w-lg p-10">
        <h1 className="mb-4 text-xl font-bold">NestCRM</h1>
        {error
          ? 'Unable to load this shortlist. Please try again.'
          : 'This shortlist is no longer available. Please request an updated link.'}
      </main>
    );
  return <Shortlist data={data} />;
}
