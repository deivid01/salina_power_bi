import { redirect } from 'next/navigation';
import { actor } from './auth';
import { ApiError } from './http';

// Páginas internas exigem sessão válida e senha pessoal já definida.
export async function requirePageAccess() {
  try {
    await actor();
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/login');
    if (e instanceof ApiError && e.code === 'PASSWORD_CHANGE_REQUIRED') redirect('/trocar-senha');
    throw e;
  }
}
