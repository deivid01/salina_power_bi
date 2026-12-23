import { readFile, unlink } from 'node:fs/promises';
import { assertLocalQaDatabase } from './qa-environment';
try {
  process.loadEnvFile();
} catch {}
assertLocalQaDatabase();
const { db } = await import('../src/server/db');
try {
  const qa = JSON.parse(await readFile('.local/qa.json', 'utf8')) as {
    users: { id: string; email: string }[];
  };
  const users = qa.users.filter((u) => u.email.endsWith('@qa.salina.invalid'));
  await db.session.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({
    where: { id: { in: users.map((u) => u.id) }, email: { endsWith: '@qa.salina.invalid' } },
  });
  await unlink('.local/qa.json');
  console.log('Usuários e sessões temporários de QA removidos. Trilha de auditoria preservada.');
} finally {
  await db.$disconnect();
}
