import { PrismaClient } from '@/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { databaseUrl } from './config';
const globalDb = globalThis as unknown as { salinaDb?: PrismaClient };
export const db =
  globalDb.salinaDb ??
  new PrismaClient({
    adapter: new PrismaPg({
      connectionString: databaseUrl(),
      max: 8,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    }),
  });
if (process.env.NODE_ENV !== 'production') globalDb.salinaDb = db;
