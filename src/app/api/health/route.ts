import { getApiBaseUrl } from '@/lib/api/client';
export async function GET() {
  try {
    const response = await fetch((process.env.INTERNAL_API_URL || getApiBaseUrl()) + '/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    return Response.json(await response.json(), { status: response.status });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
