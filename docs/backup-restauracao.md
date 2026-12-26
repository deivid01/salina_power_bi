# Backup e restauração

Banco exclusivo: salina_bi. Clientes pg_dump/pg_restore compatíveis com a versão do servidor devem estar no PATH ou na pasta indicada por PG_BIN_DIR.

A cópia da pasta `.local/postgres` não substitui o backup lógico verificado.

No servidor Ubuntu, o backup é diário e automático: veja [Implantação no Ubuntu](implantacao-ubuntu.md#backup-diário). O restante desta página trata do backup manual.

## Backup

Com DATABASE_URL configurada por ambiente, executar `npm run db:backup`. Se as ferramentas não estiverem no PATH, definir antes `$env:PG_BIN_DIR` com a pasta delas. O script cria arquivo custom em backups/salina-bi-<timestamp>.dump, usando PGHOST/PGPORT/PGUSER/PGPASSWORD/PGDATABASE exclusivamente no ambiente do processo. Não passa senha ou URL com senha em argumentos. Exclui ownership/ACL do dump para permitir revisão no destino isolado.

Verificar o arquivo com `node scripts/database-ops.mjs verify backups/<arquivo>.dump`, registrar tamanho e SHA-256 e armazenar em destino corporativo protegido. Dumps contêm despesas, hashes de senha e auditoria; exigem restrição de acesso, criptografia no armazenamento e política de retenção definida pela empresa. Nenhum destino externo ou prazo arbitrário foi configurado.

## Ensaio de restauração

O DBA deve criar um **banco vazio salina_bi_test**, com proprietário e isolamento próprios. Definir DATABASE_URL desse banco e SALINA_RESTORE_ACK=RESTORE_DEDICATED_TEST_DATABASE, e executar `npm run db:restore -- backups/<arquivo>.dump`.

O comando recusa restauração automática em salina_bi e outros bancos. Não usa --clean; uma base já preenchida deve falhar e manter integridade pela transação única. Não apagar uma base existente para repetir o teste. Usar um banco de ensaio vazio preparado pelo administrador.

Depois, comparar contagens das tabelas, valores de controle, versões de metas/despesas, auditoria e checkpoints. Iniciar a aplicação contra o banco restaurado em uma porta isolada e testar leitura/autorização. Guardar as evidências do ensaio.

## Recuperação em produção

Parar somente app/worker do Salina BI e preservar o banco atual para investigação. O DBA deve restaurar o backup verificado em ambiente isolado, validar, decidir o corte e atualizar somente a DATABASE_URL do projeto. Não há restauração destrutiva automática sobre a base operacional. Revogar sessões após recuperação se a política corporativa exigir.

O Oracle não é incluído neste backup: a aplicação não administra nem restaura o ERP. Logo e código ficam no repositório. Segredos devem ter um procedimento corporativo de recuperação separado dos backups de dados.

## Repetição do ensaio local

`npx tsx scripts/qa-backup-restore.ts` exige o PostgreSQL embarcado em loopback e recusa continuar se salina_bi_test já existir. Para um novo ensaio, o administrador deve preparar um novo destino vazio; não remover bancos existentes para contornar a proteção.

Fontes das ferramentas: [PostgreSQL para Windows](https://www.postgresql.org/download/windows/) e [binários oficiais EDB](https://www.enterprisedb.com/download-postgresql-binaries?lang=en).
