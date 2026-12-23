import { defineConfig } from 'prisma/config';
import { databaseUrl } from './src/server/config';
try {
  process.loadEnvFile();
} catch {}
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: databaseUrl(),
  },
});
