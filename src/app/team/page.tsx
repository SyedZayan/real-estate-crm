import { Team } from '@/components/team/TeamWorkspace';

export default function TeamPage() {
  return <Team direct={Boolean(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY)} />;
}
