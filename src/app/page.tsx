import { redirect } from 'next/navigation';
import { requirePageAccess } from '@/server/page-access';
export default async function Home() {
  await requirePageAccess();
  redirect('/dashboard');
}
