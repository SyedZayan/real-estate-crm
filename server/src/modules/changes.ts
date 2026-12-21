import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

type Topic = 'inventory' | 'team' | 'leads' | 'sales' | 'documents' | 'company' | 'visits';
type Versions = Partial<Record<Topic, string>>;
const offices = new Map<string, Versions>();
const office = (req: FastifyRequest) => (req.params as { branch?: string })?.branch ?? 'main';

// Take the snapshot before reading the profile so a concurrent change isn't skipped.
export function versions(req: FastifyRequest) {
  return offices.get(office(req)) ?? {};
}

function topic(req: FastifyRequest): Topic | undefined {
  const path = req.routeOptions.url?.replace(/^\/api\/v1(?:\/w\/:branch)?/, '');
  if (path === '/crm/:resource') {
    const { resource } = req.params as { resource: string };
    const body = req.body as { action?: string; values?: Record<string, unknown> } | undefined;
    if (resource === 'rep_permissions')
      return body?.values?.disabled !== undefined ? 'team' : undefined;
    if (['team_access', 'team_assign'].includes(resource)) return 'team';
    if (
      ['edit_listing', 'edit_listing_media', 'create_inventory_project', 'make_share'].includes(
        resource,
      )
    )
      return 'inventory';
    if (['log_lead_contact', 'change_follow_up', 'log_message', 'bulk_leads'].includes(resource))
      return 'leads';
    if (resource === 'save_visit') return 'visits';
    if (
      [
        'book_property_unit',
        'record_payment',
        'plan_payments',
        'custom_plan',
        'refund_payment',
        'change_commission',
        'set_goal',
      ].includes(resource)
    )
      return 'sales';
    if (!body?.action || resource === 'notice_reads') return;
    if (
      [
        'units',
        'projects',
        'buildings',
        'unit_locations',
        'project_media',
        'client_shares',
      ].includes(resource)
    )
      return 'inventory';
    return 'leads';
  }
  if (path?.startsWith('/documents')) return 'documents';
  if (path?.startsWith('/subscription/') || path === '/branches') return 'company';
  if (['/auth/invite', '/auth/signup', '/auth/activate', '/auth/profile'].includes(path ?? ''))
    return 'team';
}

export function trackChanges(app: FastifyInstance) {
  app.addHook('onSend', async (req, reply, payload) => {
    if (req.method !== 'GET' && reply.statusCode >= 200 && reply.statusCode < 300) {
      const key = topic(req);
      if (key) offices.set(office(req), { ...versions(req), [key]: randomUUID() });
    }
    return payload;
  });
}
