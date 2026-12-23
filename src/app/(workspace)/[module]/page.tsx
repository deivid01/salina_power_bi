import { notFound, redirect } from 'next/navigation';
import { Workspace } from '@/components/workspace';
const modules = [
  'dashboard',
  'compras',
  'despesas',
  'dre',
  'ciclo',
  'giro',
  'liquidez',
  'horizontal',
  'vertical',
  'estoque',
  'metas',
  'administracao',
  'integracao',
  'auditoria',
  'referencias',
];
export default async function Module({ params, searchParams }: PageProps<'/[module]'>) {
  const { module } = await params;
  if (module === 'margens') {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(await searchParams)) {
      if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
      else if (value !== undefined) query.set(key, value);
    }
    redirect(query.size ? `/dashboard?${query}` : '/dashboard');
  }
  if (!modules.includes(module)) notFound();
  return <Workspace module={module} />;
}
