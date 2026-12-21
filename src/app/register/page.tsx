import WorkspaceForm from '@/components/team/WorkspaceForm';
import { BrandLogo } from '@/components/layout/BrandLogo';
export default function Register() {
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
      <section className="w-full min-w-0 max-w-md space-y-6 rounded-3xl border bg-card p-5 shadow-sm sm:p-8">
        <BrandLogo size={36} tagline="Company registration" />
        <WorkspaceForm />
        <a
          href="/login"
          className="block border-t pt-4 text-center text-sm font-medium text-primary"
        >
          Back to sign in
        </a>
      </section>
    </main>
  );
}
