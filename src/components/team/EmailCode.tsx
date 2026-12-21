import { Input } from '@/components/ui/input';

export default function EmailCode({
  email,
  local,
  edit,
}: {
  email: string;
  local: boolean;
  edit: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border bg-card p-4 text-sm">
      <p className="break-words text-muted-foreground">
        {local
          ? 'For local testing, open the latest file in your home folder under .nestcrm/outbox for'
          : 'We sent a code to'}{' '}
        <strong className="break-all text-foreground">{email}</strong>. It expires in 10 minutes.
      </p>
      <label className="block space-y-2 font-medium">
        <span>8-digit verification code</span>
        <Input
          autoFocus
          required
          name="verification"
          inputMode="numeric"
          maxLength={8}
          autoComplete="one-time-code"
          pattern="[0-9]{8}"
          className="h-12 text-lg text-center tracking-[0.25em]"
        />
      </label>
      <button type="button" className="text-xs font-semibold text-primary" onClick={edit}>
        Go back to edit details or request a new code
      </button>
    </div>
  );
}
