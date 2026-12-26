# Implantação no Ubuntu

O servidor usa systemd, sem Docker. A alternativa com Docker/Compose, descrita no fim, não foi testada. O build Windows não deve ser levado como executável Linux, pois existem dependências nativas.

## Como está organizado

| Item                                | Função                                                         |
| ----------------------------------- | -------------------------------------------------------------- |
| `/opt/salina-bi/repo`               | checkout de `main`, usado para compilar                        |
| `/opt/salina-bi/releases/<commit>`  | versões compiladas; ficam a atual e as duas anteriores         |
| `/opt/salina-bi/current`            | link para a versão no ar                                       |
| `/opt/salina-bi/oracle`             | Instant Client 19c x64 (Linux)                                 |
| `/etc/salina-bi.env`                | configuração e segredos, legível somente pelo root             |
| `/var/backups/salina-bi`            | backups feitos antes de cada migration; ficam os cinco últimos |
| `/var/backups/salina-bi/diario`     | backup diário de todos os bancos do PostgreSQL do servidor     |
| `salina-bi-web`, `salina-bi-worker` | painel e leitura do ERP, com o usuário `salina-bi`             |
| `salina-bi-monitor`                 | monitor de recursos, na porta 3011, só para a própria máquina  |
| `salina-bi-deploy.timer`            | procura commit novo em `main` a cada minuto                    |
| nginx, site `salina-bi`             | atende `http://bi.salina.com.br` e repassa à porta 3010        |

O PostgreSQL é o do servidor, com banco `salina_bi` e papel `salina_bi_app` exclusivos. Os arquivos das unidades e do script estão em `infra/ubuntu`.

## Atualização automática

A cada commit novo em `main`, `salina-bi-deploy` instala as dependências, executa os testes unitários e compila em separado. Se houver migration pendente, para o worker, faz backup e aplica. Depois troca o link, reinicia o painel e espera `/api/ready`. Se algo falhar, a versão anterior continua no ar ou volta. O mesmo commit é tentado três vezes seguidas e, depois, uma vez por hora; um commit novo zera a contagem.

A volta automática troca o código, não o banco. Por isso, toda migration precisa funcionar também com a versão anterior. Quem consegue enviar para `main` consegue publicar no servidor: proteja a conta do GitHub com verificação em duas etapas.

O script instalado em `/usr/local/sbin` e as unidades não se atualizam sozinhos, porque rodam como root. Após mudar `infra/ubuntu`, reinstale os arquivos.

## Operação

- Situação: `systemctl status salina-bi-web salina-bi-worker salina-bi-deploy.timer`
- Registro da publicação: `journalctl -u salina-bi-deploy -n 100`
- Tentar de novo um commit que falhou: `sudo salina-bi-deploy --retry`
- Criar a primeira conta em um banco vazio: `sudo salina-bi-admin`
- Pausar as atualizações: `sudo systemctl stop salina-bi-deploy.timer`
- Alterar configuração: editar `/etc/salina-bi.env` e reiniciar `salina-bi-web` e `salina-bi-worker`

O painel aceita conexões somente de redes internas (`IPAddressAllow`). Sem HTTPS, a senha trafega sem criptografia na rede.

## Backup diário

`salina-bi-backup.timer` roda todo dia à 1h, horário de São Paulo. Cada execução cria uma pasta `AAAA-MM-DD_HHMM` com um arquivo por banco, os usuários do PostgreSQL e as somas SHA-256. O arquivo é lido por inteiro antes de ser aceito; se algo falhar, o backup anterior continua guardado e há mais duas tentativas, a cada 10 minutos. Ficam os 14 mais recentes e o primeiro de cada mês, por seis meses.

Os arquivos ficam no disco da própria VM. **Eles não protegem contra a perda da VM ou do disco**: para isso, copie a pasta para outro equipamento. Eles contêm dados do negócio e hashes de senha; só o root consegue ler.

```bash
sudo install -m 750 infra/ubuntu/salina-bi-backup.sh /usr/local/sbin/salina-bi-backup
sudo install -m 644 infra/ubuntu/salina-bi-backup.{service,timer} /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now salina-bi-backup.timer
```

- Fazer agora: `sudo systemctl start salina-bi-backup`
- Conferir: `journalctl -u salina-bi-backup -n 20` e `systemctl list-timers salina-bi-backup.timer`
- Testar a restauração, sem tocar no banco em uso:

```bash
sudo -u postgres createdb restauracao_teste
sudo cat /var/backups/salina-bi/diario/<data>/salina_bi.dump | sudo -u postgres pg_restore --exit-on-error -d restauracao_teste
sudo -u postgres dropdb restauracao_teste
```

## Aumentar o disco

Depois de aumentar o disco no VMware, com um backup recente guardado fora da VM:

```bash
echo 1 | sudo tee /sys/class/block/sda/device/rescan
sudo growpart --dry-run /dev/sda 3
sudo growpart /dev/sda 3
sudo pvresize /dev/sda3
sudo lvextend -l +100%FREE /dev/ubuntu-vg/ubuntu-lv
sudo resize2fs /dev/ubuntu-vg/ubuntu-lv
```

O serviço continua no ar. O início da partição não pode mudar: confira na saída do `--dry-run`.

## Monitor de recursos

`https://bi.salina.com.br/resourcemonitor` mostra a VM, os serviços, o PostgreSQL, as leituras do Solidus, 7 dias de histórico, as ocorrências e os erros registrados. O BI não tem link para ele. Só entra quem tem o perfil Administrador (TI), com o mesmo usuário e senha do BI; a verificação é feita no servidor a cada consulta.

É um serviço à parte, que continua no ar quando o painel para. Se o PostgreSQL cair, quem já estava no monitor continua vendo os dados até a sessão vencer, mas ninguém novo consegue entrar. Se a VM ou o nginx pararem, o monitor para junto.

- **Só leitura:** roda com o usuário `salina-bi`, sem as credenciais do ERP, e não reinicia nem altera serviço algum. O Solidus é avaliado pelas leituras que o worker já faz.
- **Limites de alerta:** ficam em `limits`, em `src/monitor/rules.ts`. Uma ocorrência só é aberta ou encerrada depois de duas medições seguidas.
- **Histórico:** em `/var/lib/salina-bi-monitor`, fora do PostgreSQL. Apagar a pasta só zera os gráficos e as ocorrências.
- **Sem o navegador:** `sudo systemd-run --wait --pipe -q -p User=salina-bi -p SupplementaryGroups=systemd-journal -p EnvironmentFile=/etc/salina-bi.env -p WorkingDirectory=/opt/salina-bi/current node monitor.mjs --once` imprime o estado atual.

Instalar ou atualizar, depois que a versão com o monitor estiver no ar:

```bash
cd /opt/salina-bi/repo
sudo install -m 644 infra/ubuntu/salina-bi-{web,worker,monitor}.service /etc/systemd/system/
sudo install -m 750 infra/ubuntu/salina-bi-deploy.sh /usr/local/sbin/salina-bi-deploy
sudo systemctl daemon-reload
sudo systemctl enable --now salina-bi-monitor
sudo systemctl restart salina-bi-web salina-bi-worker
sudo install -m 644 infra/ubuntu/nginx-salina-bi-https.conf /usr/local/lib/salina-bi/nginx-https.conf
sudo install -m 644 infra/ubuntu/nginx-salina-bi-https.conf /etc/nginx/sites-available/salina-bi
sudo nginx -t && sudo systemctl reload nginx
```

Retirar: `sudo systemctl disable --now salina-bi-monitor` e remova o bloco `location /resourcemonitor` do site do nginx.

## Endereço sem porta

O nginx do servidor já atendia outro sistema na porta 80. O painel usa um site próprio, sem alterar o existente:

`navegador → nginx (porta 80, nome bi.salina.com.br) → 127.0.0.1:3010`

- **Arquivos:** `infra/ubuntu/nginx-salina-bi.conf`, instalado em `/etc/nginx/sites-available/salina-bi` com link em `sites-enabled`, e `/etc/systemd/system/nginx.service.d/salina-bi-restart.conf`, que faz o nginx voltar após uma falha.
- **Somente rede interna:** pelo proxy, `IPAddressAllow` não enxerga a origem real de quem acessa. Quem mantém o painel interno são as regras `allow` e `deny` do site; não as remova. Elas dependem de o roteador preservar o endereço de quem vem de fora.
- **Endereços aceitos:** `APP_URL` é o principal e `APP_ALLOWED_ORIGINS` lista os outros, em `/etc/salina-bi.env`. Um endereço fora dessa lista abre a tela, mas recebe "Origem não autorizada" ao entrar ou gravar.
- **Sessão:** cada endereço tem a sua. Quem entrou por IP precisa entrar de novo pelo nome.

Alterar o site: `sudo nginx -t && sudo systemctl reload nginx`. Registros em `/var/log/nginx/salina-bi_access.log` e `salina-bi_error.log`. Testar sem depender do DNS:

```bash
curl -I --resolve bi.salina.com.br:80:IP_DO_SERVIDOR http://bi.salina.com.br/login
```

Desfazer, mantendo o acesso por `http://IP_DO_SERVIDOR:3010`:

```bash
sudo rm /etc/nginx/sites-enabled/salina-bi
sudo rm /etc/systemd/system/nginx.service.d/salina-bi-restart.conf
sudo nginx -t && sudo systemctl daemon-reload && sudo systemctl reload nginx
sudo sed -i '/^APP_ALLOWED_ORIGINS=/d' /etc/salina-bi.env
sudo systemctl restart salina-bi-web
```

A cópia da configuração anterior do nginx e do `.env` fica em `/var/backups/salina-bi-proxy/<data>`, legível somente pelo root.

## HTTPS

> **Outros sites no mesmo nginx:** enquanto a porta 443 está fechada, o navegador que tenta `https://` volta sozinho para `http://`. Depois que o painel abre a 443, essa volta deixa de acontecer: os outros nomes recebem `ERR_SSL_UNRECOGNIZED_NAME_ALERT`. Antes de ativar o HTTPS do painel, emita um certificado para cada site que já usa a porta 80 e inclua `listen 443 ssl` no site dele.

Como o painel só existe na rede interna, o Let's Encrypt não consegue acessá-lo. A posse do endereço é comprovada por um registro TXT temporário em `_acme-challenge.bi.salina.com.br`, criado e removido pela API do cPanel.

Instalar ou atualizar os arquivos:

```bash
sudo install -D -m 644 infra/ubuntu/salina-bi-dns.mjs /usr/local/lib/salina-bi/dns.mjs
sudo install -m 644 infra/ubuntu/nginx-salina-bi-https.conf /usr/local/lib/salina-bi/nginx-https.conf
sudo install -m 750 infra/ubuntu/salina-bi-https.sh /usr/local/sbin/salina-bi-https
```

Ligar o HTTPS: crie um token em **cPanel > Segurança > Gerenciar tokens de API** e execute `sudo salina-bi-https`. O comando pede o usuário e o token, ensaia a emissão, emite o certificado, troca o site do nginx, ajusta `/etc/salina-bi.env` e testa a renovação. Se o painel não responder em HTTPS, a configuração anterior volta sozinha.

- **Depois da troca:** `http://bi.salina.com.br` leva ao HTTPS. Entrar por `http://IP_DO_SERVIDOR:3010` deixa de funcionar, porque a sessão passa a exigir HTTPS.
- **Token:** fica em `/etc/salina-bi-cpanel.env`, legível somente pelo root. Ele dá acesso à conta de hospedagem, não só ao DNS; não o copie para outro lugar.
- **Renovação:** feita pelo `certbot.timer`. Se o token vencer ou for apagado, ela para e o certificado expira. Troque com `sudo salina-bi-https --token`, que também testa a renovação.
- **Conferir a validade:** `sudo certbot certificates`.
- **Validações seguidas:** entre uma e outra, o script espera 2 minutos. Antes disso, a resposta de DNS anterior ainda pode estar em cache, e o Let's Encrypt recusa com "Incorrect TXT record".

Voltar ao HTTP, com a cópia guardada pelo comando:

```bash
sudo cp -a /var/backups/salina-bi-proxy/<data>-https/site /etc/nginx/sites-available/salina-bi
sudo cp -a /var/backups/salina-bi-proxy/<data>-https/env /etc/salina-bi.env
sudo nginx -t && sudo systemctl reload nginx && sudo systemctl restart salina-bi-web
```

# Alternativa com Docker (não testada)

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
