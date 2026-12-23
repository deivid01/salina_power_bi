# Atualização e rollback

Não executar no servidor sem autorização. A implantação com Docker no Ubuntu e o rollback ainda não foram ensaiados.

## Atualização

Registrar commit e imagem atuais, executar backup lógico e ensaio de restauração. Ler migrations e garantir compatibilidade com a versão anterior. Validar lint, tipos, testes, build e o artefato exato em homologação. Construir uma imagem identificada pelo commit, sem segredos no contexto.

Parar somente o worker do projeto para evitar leitura durante alteração do schema. Aplicar migrations versionadas no banco dedicado e iniciar a imagem aprovada da aplicação. Verificar readiness, login, escopos, despesas, exportações e janela pequena de sincronização. Somente então reiniciar o worker e observar uma execução concluída.

Não rodar prisma migrate reset, db push ou comandos de limpeza em produção. Não aplicar alterações a outros serviços ou bases do servidor. Manter o artefato anterior disponível até o aceite.

## Rollback

Desabilitar o agendamento e parar somente o worker do Salina BI. Se o schema permanecer compatível, voltar à imagem/commit anterior, verificar readiness e testar os fluxos antes de retomar as leituras. Não supor compatibilidade de uma migration sem análise.

Se houver mudança incompatível de schema, não executar SQL inverso improvisado. Preservar a base atual, restaurar backup em banco isolado com o DBA, reconciliar dados gravados após o backup e planejar o corte. A restauração pode perder lançamentos posteriores se não forem reconciliados; a decisão exige o responsável pelos dados.

A aplicação não altera o Oracle, portanto não existe rollback de ERP. Checkpoints são atômicos com os fatos e só avançam após sucesso. Períodos antigos podem ser relidos em lotes controlados depois da recuperação, respeitando as definições de origem.
