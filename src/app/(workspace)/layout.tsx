import { requirePageAccess } from '@/server/page-access';
export default async function Protected({ children }: { children: React.ReactNode }) {
  await requirePageAccess();
  return children;
}
