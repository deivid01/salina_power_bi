import type { Prisma } from '@/generated/prisma/client';
import { ApiError } from './http';

export const userSelect = {
  id: true,
  name: true,
  username: true,
  email: true,
  role: true,
  storeIds: true,
  sensitive: true,
  active: true,
  mustChangePassword: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export async function ensureAvailable(
  tx: Prisma.TransactionClient,
  { username, email }: { username?: string; email?: string | null },
  id?: string,
) {
  const other = id ? { id: { not: id } } : {};
  if (username && (await tx.user.count({ where: { username, ...other } })))
    throw new ApiError(409, 'USERNAME_TAKEN', 'Este nome de usuário já está em uso.');
  if (email && (await tx.user.count({ where: { email, ...other } })))
    throw new ApiError(409, 'EMAIL_TAKEN', 'Este e-mail já está em uso por outra conta.');
}
