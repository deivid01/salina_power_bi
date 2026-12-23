import { assertLocalQaDatabase } from '../../scripts/qa-environment';

export default async function setup() {
  assertLocalQaDatabase();
  if (new URL(process.env.DATABASE_URL!).port !== '15433')
    throw new Error('E2E exige cluster exclusivo da run 3.');
  const { db } = await import('../../src/server/db');
  // Cada rodada começa com os contadores do cluster de QA vazios; o limitador real permanece ativo.
  await db.rateLimit.deleteMany();
  await db.$disconnect();
}
