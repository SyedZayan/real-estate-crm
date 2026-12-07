'use client';

import { createContext, useContext, type ReactNode } from 'react';

interface WorkspaceIdentity {
  slug: string;
  name: string;
  user: { full_name: string; email: string; avatar_url?: string | null; role: 'admin' | 'sales_rep' };
}

const WorkspaceContext = createContext<WorkspaceIdentity | null>(null);

export function CrmWorkspace({ value, children }: { value: WorkspaceIdentity; children: ReactNode }) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useCrmWorkspace() {
  return useContext(WorkspaceContext);
}
