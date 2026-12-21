'use client';
import { useLive } from '@/lib/live';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { apiRequest } from '@/lib/api/client';
export default function Notice() {
  const [text, show] = useState('');
  const live = useLive('company');
  useEffect(() => {
    const controller = new AbortController();
    apiRequest<{ onboarded: boolean; phase: string; ends: string | null; zone: string }>(
      '/subscription/notice',
      { signal: controller.signal },
    )
      .then((a) => {
        show('');
        if (['expired', 'grace'].includes(a.phase))
          show(
            a.phase === 'expired'
              ? 'Read-only access · Renew your subscription'
              : 'Grace period · Submit your payment',
          );
        else if (!a.onboarded) show('Welcome to NestCRM · Finish company setup');
        else if (a.ends && Date.parse(a.ends) - Date.now() < 7 * 86400000)
          show(
            'Your ' +
              (a.phase === 'trial' ? 'trial' : 'subscription') +
              ' ends ' +
              new Date(a.ends).toLocaleDateString('en-GB', { timeZone: a.zone }),
          );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [live]);
  return text ? (
    <Link
      className="block rounded-xl border bg-card p-4 text-sm font-medium text-primary"
      href="/company"
    >
      {text} →
    </Link>
  ) : null;
}
