-- Companion credentials table for standalone Node.js authentication.
-- Does not alter existing Supabase auth.users or profiles columns.
CREATE TABLE IF NOT EXISTS public.node_auth_credentials (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
