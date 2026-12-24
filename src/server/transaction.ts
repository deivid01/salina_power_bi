import type { Prisma } from '@/generated/prisma/client';
import { db } from './db';
import { isWriteConflict } from './errors';

// O PostgreSQL desfaz a transação em conflito com outra. A repetição relê os dados e revalida as regras.
export async function serializable<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 1; ; attempt++)
    try {
      return await db.$transaction(run, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (attempt === 3 || !isWriteConflict(error)) throw error;
    }
}
