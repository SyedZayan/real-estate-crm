import { redirect } from 'next/navigation';

export default function JoinAgencyPage() {
  redirect('/login?register=staff');
}
