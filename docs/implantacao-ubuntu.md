# Implantação manual no Ubuntu

Nenhuma implantação foi executada. Docker/Compose, cliente Oracle Linux, proxy, certificados e conectividade do Ubuntu ainda precisam de teste no servidor autorizado. O build Windows não deve ser levado como executável Linux, pois existem dependências nativas.

## Diagnóstico anterior à implantação

Executar apenas após autorização de acesso ao servidor: inventariar `ss -ltn`, `docker ps`, versões do PostgreSQL, Docker, Compose e Node, uso de disco/memória e serviços existentes. Verificar a porta sugerida 3001; não parar processos ou mudar portas, firewall, pg_hba.conf ou configurações globais para acomodar o projeto.

Solicitar ao administrador um banco **salina_bi dedicado** e papel exclusivo, com privilégios somente nesse banco. Um DBA deve decidir a criação/gestão; não usar credenciais de outros sistemas. Os scripts recusam nomes diferentes de salina_bi/salina_bi_test. Não executar migrations enquanto o isolamento não tiver sido verificado.

Solicitar uma conta Oracle com apenas os SELECTs necessários. Oracle 11.2 exige Thick com Instant Client 19c x64 compatível. Baixar o cliente Linux do fornecedor, verificar hash e licença e preparar uma pasta exclusiva, legível para UID 1000. Não reutilizar DLLs Windows. O loader Linux usa LD_LIBRARY_PATH antes da inicialização.

## Configuração

Copiar .env.example para um .env privado no checkout de produção, com acesso restrito ao operador. Configurar APP_URL com o endereço HTTPS exato, SESSION_SECURE=true, DATABASE_URL do banco dedicado, Oracle e ORACLE_CLIENT_DIR (caminho do cliente Linux no host). Em contêiner, DATABASE_URL não pode apontar a 127.0.0.1 se o banco está no host; o administrador deve fornecer um endereço acessível pela rede Docker já aprovada. Não mudar o PostgreSQL corporativo automaticamente.

O Compose não cria um PostgreSQL adicional e publica a aplicação somente em loopback. O proxy corporativo deve fornecer HTTPS e acesso pela rede interna. A porta 3001 é configurável via APP_PORT.

## Sequência de implantação autorizada

1. Fixar o commit/tag aprovado, guardar backup e registrar a imagem anterior.
2. Revisar `docker compose config --quiet` e as variáveis sem imprimir segredos.
3. Executar `docker compose build app worker`.
4. Aplicar migrations exclusivamente no banco dedicado: `docker compose --profile operations run --rm worker npm run db:migrate`.
5. Provisionar o primeiro administrador com ADMIN_NAME, ADMIN_EMAIL e ADMIN_PASSWORD fornecidos por ambiente seguro ao comando `npm run admin:create`, sem senha em argumentos ou histórico. Limpar as variáveis após o uso.
6. Iniciar `docker compose up -d app` e verificar `/api/ready`.
7. Configurar HTTPS e DNS/restrição de rede com o administrador da infraestrutura. `infra/nginx.conf.example` é referência para revisão, não uma configuração já aplicada.
8. Entrar, criar perfis gerenciais autorizados e executar uma leitura de até quatro dias na integração.
9. Iniciar o worker com `docker compose --profile operations up -d worker`, depois habilitar o agendamento na aplicação se a carga do Oracle tiver sido aprovada.
10. Testar cookies Secure, escopo por loja, fluxo de despesas, sincronização, backup/restauração e responsividade antes do aceite.

Para systemd sem Docker, usar Node 24, instalar dependências com npm ci, configurar o loader Oracle antes do processo, rodar npm run build e npm start com BIND_HOST=127.0.0.1; worker separado com npm run worker. Usar usuário e diretórios exclusivos, EnvironmentFile protegido e unidades revisadas pelo administrador. Não há unidade instalada automaticamente.

O acesso HTTP por IP requer avaliação local e cookies sem Secure. Esta preparação mantém o serviço em loopback e prioriza HTTPS; não recomenda publicar a sessão corporativa permanentemente por HTTP.
