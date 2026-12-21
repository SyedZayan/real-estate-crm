// Only form defaults travel in the fragment. They never authorize workspace access.
export function registrationLink(name: string, email: string, origin: string) {
  const base = new URL(process.env.NEXT_PUBLIC_CRM_URL?.trim() || origin);
  if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password) {
    throw new Error('Invalid CRM URL');
  }
  const url = new URL('/login?mode=signup', base);
  url.hash = new URLSearchParams({ name: name.trim(), email: email.trim() }).toString();
  return url;
}

export function registrationDefaults(hash: string) {
  const fields = new URLSearchParams(hash.replace(/^#/, ''));
  const name = fields.get('name')?.trim();
  const email = fields.get('email')?.trim();
  if (
    !name ||
    name.length > 100 ||
    !email ||
    email.length > 254 ||
    /[\r\n]/.test(name) ||
    !/^[^\s@]+@[^\s@]+$/.test(email)
  )
    return null;
  return { name, email };
}

export function gmailDraft(name: string, email: string, link: string,identity={company:'NestCRM',greeting:''} as {company:string;greeting?:string}) {
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: email.trim(),
    su: 'Join '+identity.company+' on NestCRM',
    body: [
      'Hi ' + name.trim() + ',',
      identity.greeting||'Please use this link to register for our '+identity.company+' workspace.',
      link,
      'Choose a password and verify your work email. I’ll review your registration and assign your projects.',
      'Thanks!',
    ].join('\n\n'),
  });
  return 'https://mail.google.com/mail/?' + params.toString();
}
