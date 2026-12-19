import type { Building, Project, PropertyUnit } from '@/lib/types/crm';
import { apiRequest } from './client';

export const nodeProjectsApi = {
  async listProjects() {
    const res = await apiRequest<{ projects: Project[] }>('/projects');
    return res.projects;
  },

  async createProject(payload: Record<string, unknown>) {
    return apiRequest<{ project: Project; building: Building | null }>('/projects', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async listBuildings(projectId?: string) {
    const qs = projectId ? `?project_id=${projectId}` : '';
    const res = await apiRequest<{ buildings: Building[] }>(`/buildings${qs}`);
    return res.buildings;
  },

  async createBuilding(payload: { project_id: string; name: string; total_floors: number }) {
    const res = await apiRequest<{ building: Building }>('/buildings', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.building;
  },

  async listUnits(buildingId?: string) {
    const qs = buildingId ? `?building_id=${buildingId}` : '';
    const res = await apiRequest<{ units: PropertyUnit[] }>(`/units${qs}`);
    return res.units;
  },

  async createUnit(payload: Record<string, unknown>) {
    const res = await apiRequest<{ unit: PropertyUnit }>('/units', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res.unit;
  },

  async editListing(id: string, payload: Record<string, unknown>) {
    const res = await apiRequest<{ unit: PropertyUnit }>(`/units/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return res.unit;
  },

  async editMedia(id: string, expected_updated_at: string, media: string[]) {
    const res = await apiRequest<{ unit: PropertyUnit }>(`/units/${id}/media`, {
      method: 'PATCH',
      body: JSON.stringify({ expected_updated_at, media }),
    });
    return res.unit;
  },

  async signUploadUrl(payload: { filename: string; content_type: string; unit_id?: string }) {
    return apiRequest<{ path: string; uploadUrl: string; expiresIn: number }>('/media/sign-upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async signReadUrls(paths: string[]) {
    const res = await apiRequest<{ urls: Array<{ path: string; signedUrl: string }> }>('/media/sign-urls', {
      method: 'POST',
      body: JSON.stringify({ paths }),
    });
    return res.urls;
  },

  async searchMapUnits(params: Record<string, string | number | undefined>) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiRequest<{ units: unknown[] }>(`/map/units${suffix}`);
    return res.units;
  },
};
