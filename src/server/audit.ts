import type { Prisma } from '@/generated/prisma/client';
export const snapshot = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
