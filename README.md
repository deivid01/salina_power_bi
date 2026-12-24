# Salina BI

Painel de análise comercial e gestão administrativa do Salina Supermercados. Lê as vendas, o estoque e o financeiro do ERP em modo somente leitura, guarda uma cópia em PostgreSQL e apresenta os resultados por loja, seção e período.

## O que o sistema faz

- **Vendas:** valor, custo de reposição, lucro bruto, margem, markup e markdown, por dia, loja e seção.
- **Comparações:** entre lojas e entre dois períodos, com cada loja separada ou somada.
- **Metas:** crescimento sobre o ano anterior, acompanhamento diário e metas operacionais.
- **Quebras:** visíveis e invisíveis, por produto e código de ajuste.
- **Despesas:** lançamento, rateio entre lojas e recorrência mensal.
- **Análises financeiras:** ciclo operacional e financeiro, giro de estoque, liquidez, análise horizontal e vertical.
- **Compras:** calculadora de lucro bruto e reposição por produto.
- **Usuários:** cadastro, senha padrão com troca obrigatória no primeiro acesso e auditoria.

Dado que ainda não foi lido do ERP aparece como indisponível, nunca como zero.

## Tecnologias

Next.js 16 (App Router), React 19, TypeScript, Prisma 7, PostgreSQL 18, node-oracledb, ECharts, Tailwind CSS e decimal.js.

## Requisitos

- Node.js 24 e npm
- PostgreSQL 18, ou o banco local que acompanha o projeto (`npm run db:local`)
- Acesso de leitura ao Oracle do ERP e Oracle Instant Client 19c x64

O Oracle 11.2 só aceita o modo Thick do node-oracledb, por isso o Instant Client é necessário.

## Instalação

```powershell
git clone https://github.com/deivid01/salina_power_bi.git
cd salina_power_bi
npm ci
Copy-Item .env.example .env
```

Preencha o `.env` e, em um terminal separado, inicie o banco local:

```powershell
npm run db:local
```

Com o banco no ar, crie as tabelas, o primeiro administrador e inicie o sistema:

```powershell
npm run db:migrate
.\scripts\Provisionar-Administrador.ps1
npm run dev
```

O endereço é http://127.0.0.1:3001. O script do administrador pede nome, usuário e senha sem mostrá-la na tela.

### Variáveis de ambiente

| Variável                                            | Uso                                                      |
| --------------------------------------------------- | -------------------------------------------------------- |
| `DATABASE_URL`                                      | conexão com o PostgreSQL do projeto                      |
| `LOCAL_POSTGRES_PORT`                               | porta do banco local; deve ser a mesma do `DATABASE_URL` |
| `ORACLE_HOST`, `ORACLE_PORT`, `ORACLE_SERVICE_NAME` | endereço do ERP                                          |
| `ORACLE_USER`, `ORACLE_PASSWORD`                    | conta do ERP com permissão apenas de leitura             |
| `ORACLE_MODE`, `ORACLE_CLIENT_LIB_DIR`              | modo `thick` e pasta do Instant Client                   |
| `APP_URL`, `PORT`, `BIND_HOST`                      | endereço em que o sistema responde                       |
| `APP_ALLOWED_ORIGINS`                               | outros endereços do mesmo painel, separados por vírgula  |
| `SESSION_SECURE`                                    | `true` com HTTPS; `false` só no desenvolvimento local    |
| `SYNC_INTERVAL_MINUTES`                             | intervalo da leitura automática do ERP                   |

O `.env` está no `.gitignore`. Não o envie para o repositório.

## Comandos

| Comando                | O que faz                                     |
| ---------------------- | --------------------------------------------- |
| `npm run dev`          | desenvolvimento, com verificação do banco     |
| `npm run build`        | gera a versão de produção                     |
| `npm start`            | inicia a versão de produção e a sincronização |
| `npm run db:migrate`   | aplica as migrations pendentes                |
| `npm run db:backup`    | gera um backup em `backups/`                  |
| `npm test`             | testes unitários                              |
| `npm run lint`         | regras de código                              |
| `npm run typecheck`    | tipos (depois do primeiro `build` ou `dev`)   |
| `npm run format:check` | formatação                                    |

Faça backup antes de aplicar migrations em um banco com dados.

Os testes de integração e de navegador gravam dados e exigem um banco de QA separado, na porta 15433. Eles se recusam a rodar em outro destino. Os que conferem valores do ERP dependem de `tests/private/`, que não acompanha o repositório, e são ignorados sem essa pasta.

## Estrutura

```text
src/domain       cálculos e regras, sem acesso a banco
src/server       consultas ao PostgreSQL e ao Oracle, autenticação e sincronização
src/app          páginas e rotas da API
src/components   telas e componentes
prisma           esquema e migrations
scripts          banco local, worker, backup e QA
tests            unitários, segurança, integração e navegador
```

## Segurança

- O Oracle recebe somente `SELECT`, com parâmetros. O sistema não grava no ERP.
- As senhas são guardadas com Argon2id e as sessões podem ser revogadas no servidor.
- Toda operação privada passa por autorização no servidor e fica na auditoria.

## Documentação

- [Manual do usuário](docs/manual-usuario.md)
- [Manual do administrador](docs/manual-administrador.md)
- [Arquitetura](docs/arquitetura.md)
- [Backup e restauração](docs/backup-restauracao.md)
- [Atualização e rollback](docs/atualizacao-rollback.md)
- [Implantação no Ubuntu](docs/implantacao-ubuntu.md)
