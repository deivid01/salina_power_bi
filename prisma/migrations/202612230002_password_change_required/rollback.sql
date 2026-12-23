-- Reversão manual. Contas com troca pendente voltam a entrar com a senha padrão, sem a exigência.
BEGIN;
ALTER TABLE "User" DROP COLUMN "mustChangePassword";
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '202612230002_password_change_required';
COMMIT;
