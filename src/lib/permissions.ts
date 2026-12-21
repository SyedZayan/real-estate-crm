import { crmService } from './crm-service';
type Capability =
  | 'create'
  | 'edit'
  | 'tasks'
  | 'visits'
  | 'book'
  | 'share'
  | 'documents'
  | 'upload'
  | 'reports'
  | 'ledger'
  | 'assistant';
export function can(action: Capability) {
  const user = crmService.getCurrentUser();
  return (
    user?.role === 'admin' ||
    (user?.role === 'sales_rep' && !user.disabled_actions?.includes(action))
  );
}
export function canVisit(path: string) {
  const rule = (
    { '/payments': 'ledger', '/documents': 'documents', '/reports': 'reports' } as Record<
      string,
      Capability
    >
  )[path];
  return !rule || can(rule);
}
