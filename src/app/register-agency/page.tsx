import { redirect } from 'next/navigation';

export default function RegisterAgencyPage() {
  redirect('/login?register=owner');
}
