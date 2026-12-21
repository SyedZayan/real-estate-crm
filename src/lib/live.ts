'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { initialChanges, type SessionSnapshot } from './api/auth';
import { apiRequest, ApiClientError, getApiToken, workspace } from './api/client';
import { crmService } from './crm-service';

const streams = {
  roster: ['team'],
  inventory: ['inventory', 'sales', 'team'],
  leads: ['leads', 'sales', 'team', 'visits'],
  bookings: ['sales', 'team', 'leads', 'inventory'],
  team: ['team', 'inventory', 'sales', 'company'],
  company: ['company', 'team', 'inventory', 'documents'],
  overview: ['inventory', 'team', 'sales', 'leads', 'visits', 'company'],
  operations: ['inventory', 'team', 'sales', 'leads', 'visits', 'documents', 'company'],
};
const counters = new Map<string, number>();
const subscribe = (notify: () => void) => {
  window.addEventListener('crm-sync', notify);
  return () => window.removeEventListener('crm-sync', notify);
};
export function useLive(view: keyof typeof streams) {
  return useSyncExternalStore(
    subscribe,
    () => counters.get(view) ?? 0,
    () => 0,
  );
}
function publish(changed: string[], full: boolean) {
  for (const [view, topics] of Object.entries(streams)) {
    if (full || topics.some((topic) => changed.includes(topic)))
      counters.set(view, (counters.get(view) ?? 0) + 1);
  }
  window.dispatchEvent(new Event('crm-sync'));
  window.dispatchEvent(new Event('crm-reminders'));
}

export function useWorkspaceSync(enabled: boolean) {
  const [access, reset] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const token = getApiToken(),
      branch = workspace();
    if (!token) return;
    let last = initialChanges;
    let reconciled = Date.now();
    let running = false,
      stopped = false,
      delay = 10000;
    let timer: ReturnType<typeof setTimeout>;
    const controller = new AbortController();
    const current = () => !stopped && branch === workspace() && token === getApiToken();
    function schedule() {
      clearTimeout(timer);
      if (current() && !document.hidden && navigator.onLine) timer = setTimeout(check, delay);
    }
    async function check() {
      if (running || !current() || document.hidden || !navigator.onLine) return;
      running = true;
      clearTimeout(timer);
      try {
        const { user, changes = {} } = await apiRequest<SessionSnapshot>('/auth/me', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!current()) return;
        const old = crmService.getCurrentUser();
        if (old.id !== user.id || !['admin', 'sales_rep'].includes(user.role)) {
          location.replace('/login');
          return;
        }
        const restricted =
          old.role !== user.role ||
          JSON.stringify(old.disabled_actions ?? []) !==
            JSON.stringify(user.disabled_actions ?? []);
        if (JSON.stringify(old) !== JSON.stringify(user)) crmService.syncProfile(user);
        if (restricted) reset((n) => n + 1);
        const changed = [...new Set([...Object.keys(last), ...Object.keys(changes)])].filter(
          (k) => last[k] !== changes[k],
        );
        last = changes;
        // Reconcile writes outside this API process, including direct database edits.
        const full = Date.now() - reconciled >= 120000;
        if (full) reconciled = Date.now();
        if (changed.length || full) publish(changed, full);
        delay = 10000;
      } catch (error) {
        if (!current()) return;
        if (error instanceof ApiClientError && [403, 404].includes(error.status)) {
          await crmService.logout();
          if (!stopped) location.replace('/login');
          return;
        }
        delay = Math.min(60000, delay * 2);
      } finally {
        running = false;
        schedule();
      }
    }
    function storage() {
      if (!current() && !stopped) location.replace('/login');
    }
    function resume() {
      if (document.hidden || !navigator.onLine) clearTimeout(timer);
      else void check();
    }
    schedule();
    window.addEventListener('storage', storage);
    window.addEventListener('online', resume);
    window.addEventListener('offline', resume);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener('storage', storage);
      window.removeEventListener('online', resume);
      window.removeEventListener('offline', resume);
      window.removeEventListener('focus', resume);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [enabled]);
  return access;
}
