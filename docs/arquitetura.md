# Arquitetura

Monólito modular Next.js App Router com React/TypeScript. Tailwind CSS, primitive Button no padrão shadcn com Radix Slot/CVA, TanStack Table 8, ECharts modular e formulários React Hook Form/Zod. Sem recursos remotos de fonte ou gráficos.

```mermaid
flowchart LR
  U[Navegador corporativo] --> N[Next.js: sessão, RBAC e APIs]
  N --> P[(PostgreSQL salina_bi)]
  N -->|consulta exata de estoque| O[(Oracle Intersolid)]
  W[Worker único com lock PostgreSQL] -->|SELECTs fixos, serializados| O
  W -->|transação de fatos, checkpoint e auditoria| P
```

- `src/domain`: fórmulas decimais, validação e matriz de permissões.
- `src/server`: acesso ao PostgreSQL, registro fixo de consultas Oracle, autorização, agregação e sincronização.
- `src/app/api`: adaptadores HTTP com validação, CSRF por origem nas mutações e autorização por operação/loja.
- `src/components`: navegação, filtros, formulários, tabelas e gráficos. Filtros em URL preservados entre módulos. Metas, despesas e planos usam a competência do mês inicial do filtro, identificada na tela.
- `src/app/styles`: estilos por assunto, importados por `globals.css`. Cores e medidas ficam em `tokens.css`.
- `prisma`: schema e migrations versionadas do banco exclusivo.
- `scripts`: diagnóstico, provisionamento, worker e operações locais.

## Sessões e permissões

Argon2id, 64 MiB, três iterações, paralelismo 1. Tokens aleatórios de 256 bits em cookie httpOnly/SameSite Strict, Secure por padrão e validade absoluta de oito horas. O banco armazena apenas SHA-256 do token. Não há senha embutida no sistema: a senha padrão é definida em cada cadastro e guardada só como hash. O usuário ativo é relido em cada requisição. Toda conta ativa tem acesso completo; perfis e escopos antigos não limitam acesso, exceto redefinir senha alheia e cadastrar ou alterar administrador, restritos a `administrador_ti`. Acessos às operações privadas são auditados. Logout, desativação e redefinição de senha revogam sessões no servidor.

A troca obrigatória fica em `User.mustChangePassword`. `actor()`, em `src/server/auth.ts`, recusa com 403 `PASSWORD_CHANGE_REQUIRED` toda API privada, menos a de troca de senha; `requirePageAccess()` leva as páginas a `/trocar-senha`. A flag é desligada na mesma transação que grava o novo hash.

Rate limiting persistido em PostgreSQL para login (limite global e por conta), sincronização e consulta de estoque. Mensagens de login não distinguem conta inexistente de senha incorreta. HTTPS e APP_URL exatos são obrigatórios antes da entrada em produção.

## Sincronização

O modelo implementado é releitura de janelas controladas, pois ainda não há marcador de alteração homologado que cubra todas as correções e exclusões retroativas. Até quatro dias/quatro lojas por execução, Oracle pool máximo 2 e chamadas com timeout de 15 segundos. O fluxo atual consulta serialmente para reduzir a carga.

Um advisory lock global no PostgreSQL impede workers ou atualizações manuais concorrentes. Todos os resultados Oracle são obtidos antes da transação PostgreSQL. Fatos do intervalo, checkpoints, sucesso da execução e auditoria são confirmados atomicamente. Falha mantém os fatos anteriores e registra código técnico. Um processo interrompido é marcado como interrompido na execução seguinte que obtiver o lock.

O worker relê hoje e ontem, com intervalo mínimo de cinco minutos e configuração persistida. Ele começa desativado. Janelas antigas exigem reprocessamento explícito. Não há extração histórica completa automática nem fila distribuída nesta versão. A hora apresentada é a leitura mais antiga entre os agregados selecionados; acima de 30 minutos, a tela sinaliza ausência de atualização recente.

## Precisão e rastreabilidade

Decimais na camada de domínio e PostgreSQL. Colunas BINARY_DOUBLE do Oracle são convertidas para NUMBER antes da soma, sem alegação de corrigir precisão histórica do ERP. Fatos guardam origem, versão do extrator, qualidade provisória e timestamp. Metas/despesas/orçamentos têm auditoria e controle de versão para impedir edição perdida.

Dados financeiros não homologados ficam nulos. A cobertura é verificada por data/loja a partir das execuções concluídas; ausência de sincronização não se transforma em zero. Classificação por seção usa cadastro atual do produto e precisa de homologação para reprodução histórica.

## Logs e health checks

Logs inesperados têm timestamp, módulo, operação, categoria, código, identificador e frames da stack, sem payloads, senha, token ou URL de conexão. Auditoria técnica expõe metadados das operações; snapshots financeiros permanecem protegidos no banco. `/api/health` verifica processo; `/api/ready` verifica acesso ao schema PostgreSQL. Oracle não é consultado a cada health check.

## Despesas

Expense mantém o lançamento original; ExpenseAllocation mantém snapshots monetários por loja/centro. Somas, edição e auditoria usam transações, versão otimista e constraint trigger adiada para fechar o total. RecurringExpense guarda estado/versão da série; RecurringExpenseRevision guarda regras imutáveis por vigência. Expense identifica o modelo e a revisão de origem, com unicidade por modelo/competência inclusive após exclusão lógica. A geração bloqueia a linha do modelo, limita-se a 12 meses e não executa worker/agendamento.

## Conjuntos mensais

Estoque, títulos e contabilidade usam a mesma fila e o mesmo worker, com cobertura por conjunto, mês e loja em `DatasetCoverage`. As tabelas `StockDaily`, `ProductMonth`, `ProductGroup`, `FinanceTitle` e `AccountBalance` guardam cópias do ERP, substituídas por lote na mesma transação da cobertura. As páginas analíticas consultam somente o PostgreSQL.

`ProductDaily` guarda venda, quantidade e custo de reposição por produto e dia, para a curva ABC em períodos que não são meses inteiros. É gravada na mesma transação do conjunto `inventory`, com cobertura própria (`productDaily`). Mês sem essa cobertura volta para a fila automaticamente; até ser lido, a consulta usa meses inteiros e avisa. Seção, grupo e subgrupo vêm de `ProductMonth`, isto é, do cadastro na data da última leitura do mês; `SalesDaily` guarda a seção da data da carga diária. O total das duas é igual, mas um produto que muda de seção no ERP desloca valor entre seções.
