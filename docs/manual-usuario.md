# Manual do usuário

Use sua conta individual. Toda conta ativa possui acesso completo aos módulos, às lojas 1, 3, 4 e 5, às despesas sensíveis, à administração e à auditoria. Não compartilhe credenciais: cada operação precisa identificar seu autor. Para encerrar, use Sair; a sessão é revogada no servidor.

## Entrar e alterar a própria senha

Use seu nome de usuário e senha. O usuário aparece em maiúsculas durante a digitação e a colagem; a senha não é transformada. O ícone do olho permite mostrar/ocultar a senha. Um aviso aparece se o Caps Lock estiver ligado.

**Primeiro acesso:** entre com a senha padrão que a TI entregou. O sistema abre **Crie sua senha** e só libera as outras telas depois da troca. Informe a senha padrão, a nova senha de pelo menos 6 caracteres e a confirmação. A nova senha precisa ser diferente da padrão. O mesmo acontece quando a TI redefine sua senha.

Já conectado, clique no seu nome/avatar no canto superior direito e escolha **Alterar senha**. Preencha a senha atual, a nova senha de pelo menos 6 caracteres e sua confirmação. Clique em **Salvar senha**. A mensagem “Senha alterada.” confirma a gravação; a senha antiga deixa de servir para novos logins. **Cancelar** descarta todos os campos. No celular, toque no avatar para abrir a mesma opção.

Cada pessoa altera a própria senha; a operação registra autor e horário na auditoria, sem expor os valores. Na troca do primeiro acesso, as outras sessões abertas com a senha padrão são encerradas; nas demais trocas, continuam abertas. Use **Sair da conta** para encerrar a sessão deste navegador.

## Vendas e comparações

**Vendas, margens e rentabilidades** abre no dia atual de São Paulo, com as lojas 1, 3, 4 e 5. Clique em **Hoje**, **Ontem**, **Últimos 7 dias**, **Mês atual** ou **Mês anterior** para mudar o período de uma vez. Em **Filtrar resultados**, escolha loja, datas e seção. **Realizar filtragem** aplica o recorte. A URL guarda a seleção ao recarregar ou usar Voltar e Avançar. Use **Limpar filtros** para remover o recorte e a comparação ativa e voltar à rede no dia atual.

**Comparar lojas** aceita duas ou mais lojas, período e seção. **Comparar períodos** aceita dois intervalos independentes, as mesmas lojas e a mesma seção. O resultado aparece em gráficos, um para cada unidade (reais, percentual, quantidade), com a lista de diferenças e o aviso de durações diferentes. Ao marcar duas ou mais lojas, cada uma aparece separada: escolha a **Medida** em cada gráfico, ou **Total** para ver as lojas somadas. Sem lojas marcadas, a comparação abre no total da rede, e **Por loja** separa os resultados. Abra **Ver dados em tabela** para consultar os números. **Vendas diárias** mostra o valor de cada dia. Abra **Valores por dia** para consultar os números em tabela.

**Desempenho por seções** abre sem tirar você do lugar na página. Alterne entre **Tabela** e **Gráfico** e escolha a medida; o gráfico começa em barras horizontais.

## Tipo de gráfico

Os quatro ícones acima de cada gráfico trocam entre linha, barras verticais, barras horizontais e pizza. O tipo que não serve para aqueles dados fica apagado; clique nele para ver o motivo. A pizza, por exemplo, só aparece quando as partes somam um total e não há valor negativo ou ausente. Fatias pequenas são reunidas em **Demais**. A escolha vale até recarregar a página.

Os ícones junto aos indicadores explicam a apuração comercial do relatório ABC de Vendas do Solidus. Vendas incluem PDV, balcão e N.F. de cliente (também as notas emitidas no caixa), sem cupons cancelados, com arredondamento a centavos por item, excluindo a seção Brindes p/ Sorteio. O lucro bruto usa custo de reposição. Markup mostra o lucro bruto para cada R$ 100 de custo. Markdown mostra o lucro bruto para cada R$ 100 em vendas e equivale à margem bruta comercial do Solidus. Os critérios de receita líquida, CMV contábil e resultado financeiro ficam em **Apuração e critérios financeiros**, na aba **Vendas, margens e rentabilidades**.

## Despesas e rateio

O mês da data inicial do filtro define a competência consultada. Informe descrição, categoria, centro de custo, valor, competência, vencimento e pagamento. Pago exige data de pagamento; Pendente não grava essa data. A classificação sensível fica registrada, mas não bloqueia outras contas ativas.

Em Distribuição, escolha:

- Sem rateio: uma loja recebe todo o valor.
- Igualitário: inclua/remova participantes e confira os centavos da prévia.
- Percentual: os percentuais devem somar exatamente 100%.
- Valor: a soma das parcelas precisa fechar o valor original, em centavos.
- Corporativa sem rateio: aparece uma vez no consolidado e separadamente no total corporativo; não é atribuída às lojas.

Cada parcela identifica loja e centro de custo. É possível ter centros diferentes na mesma loja. Não repita a mesma combinação. Centro de custo é um texto administrativo, sem cadastro Oracle associado automaticamente.

Exemplo: R$ 100,01 em quatro partes iguais gera R$ 25,01 + R$ 25,00 + R$ 25,00 + R$ 25,00. Na consulta da Loja 1 aparece R$ 25,01; no consolidado, R$ 100,01. O original não é somado novamente às parcelas.

Use Editar na linha para alterar valor, pagamento ou distribuição. Mesmo numa consulta filtrada por loja, a edição carrega o total original e a regra completa. Conflito de versão pede nova leitura e evita sobrescrever outra edição. Ver parcelas expande o detalhamento. Exclusão é lógica e auditada. A busca encontra partes da descrição sem diferenciar maiúsculas/minúsculas.

Há descarte explícito e proteção contra mudança de filtros/navegação com formulário alterado. Não existe recuperação automática de rascunho. Evite sair sem salvar; dados financeiros e senhas não são persistidos como rascunhos no navegador.

## Recorrência mensal

Na mesma tela, cadastre um modelo recorrente com valor padrão, distribuição, competência inicial, final opcional e dia do vencimento. Dia 31 usa o último dia em meses mais curtos. Salvar o modelo não lança despesa nem altera os totais.

Selecione Prévia e geração, escolha até 12 competências e use Conferir competências. Depois, Gerar despesas cria os lançamentos pendentes. Gerar novamente não duplica nem restaura uma despesa excluída. Não há agendamento em segundo plano nesta entrega.

Para consultar lançamentos futuros, selecione sua competência no filtro principal. A coluna Origem identifica Recorrente. Editar uma despesa gerada altera somente aquele lançamento; a competência não pode ser transferida, pois identifica o mês da série.

Editar modelo exige uma competência futura de vigência. Meses já gerados, inclusive futuros, mantêm seus valores. Para meses ainda não gerados, a prévia usa a revisão de vigência mais recente aplicável. Se houver revisões futuras sobrepostas, confira a prévia antes de gerar.

Pausar impede novas gerações e mantém os lançamentos existentes. Reativar permite nova geração explícita. Encerrar é definitivo para a série; não exclui despesas. Para uma nova série, crie outro modelo. Não use outro modelo para recriar silenciosamente uma despesa já excluída.

## Metas, compras e estoque

Em **Metas da operação**, selecione a loja. A página abre no mês atual. Use **Pesquisar metas** para selecionar outro mês. Em **Metas de vendas**, escolha o mês da nova meta e, se necessário, a seção. Informe o crescimento desejado, como `3`, e clique em **Calcular metas**. Confira as duas prévias antes de **Salvar meta**. As metas cadastradas aparecem na lista com as ações **Editar** e **Excluir**. Cada revisão mantém as bases históricas usadas no cálculo.

**Meta principal do mês** é o valor em reais que a loja precisa vender. O cálculo multiplica as vendas do mesmo mês do ano anterior por `1 + crescimento ÷ 100`. Com base de R$ 100.000 e crescimento de 3%, a meta é R$ 103.000. O mês anterior serve de comparação. O acompanhamento diário reparte a meta pelo número de dias do mês. Metas monetárias antigas continuam disponíveis no histórico.

Quando todas as lojas selecionadas têm meta, o painel mostra o consolidado. Se apenas parte delas tiver meta, o painel acompanha cada loja com meta separadamente. Use **Loja da meta** para alternar entre elas. As vendas e os demais indicadores desse painel correspondem à loja indicada, sem alterar os filtros dos outros gráficos.

Metas são mensais por loja/seção e indicador. O nome e a unidade começam vazios. Digite um nome livre ou abra a seta para pesquisar indicadores; use setas do teclado, Enter e Escape. Escolha **%**, **R$** ou **unidades** e informe, por exemplo, `31,5`. A unidade é independente do nome e fica preservada na meta salva. Cálculos conhecidos só são aplicáveis à sua unidade original; mudar a unidade não cria uma conversão ou fórmula ERP. Uma meta de toda a loja não é a soma automática das metas de seção. Edição mantém versão e auditoria.

Em **Orçamento de compras**, informe produto, loja, custo unitário, preço de venda e quantidade vendida. Quantidade para repor acompanha a vendida até ser editada. Os resultados incluem receita, custo dos itens vendidos, lucro bruto estimado, margem e custo de reposição. **Limpar cálculo** reinicia os valores. Com custo de R$ 7,00, preço de R$ 9,49 e 1.000 unidades vendidas e repostas, a receita é R$ 9.490,00, o custo é R$ 7.000,00, o lucro bruto estimado é R$ 2.490,00, a margem é 26,24% e a reposição custa R$ 7.000,00.

Pesquise produto por código interno, código de barras principal ou início da descrição (mínimo de três caracteres, até 20 resultados). Também é possível digitar um nome manual. A consulta da loja pode preencher preço e quantidade de vendas do período; quantidade exige cobertura completa e período de até 31 dias. O custo de reposição ERP só entra após conferir a base unitária e adotá-lo explicitamente; não é cotação de fornecedor. Trocar produto/loja descarta os dados anteriores da consulta. Ajustes manuais são simulações. O cálculo não inclui despesas, tributos, perdas ou demais ajustes, não informa caixa disponível e não cria pedidos. Cenários e orçamentos anteriores permanecem no backend, sem os antigos formulários na página principal.

Em **Gerenciamento de quebras**, filtre datas, loja, seção, grupo, subgrupo, produto e tipo. Ao escolher um tipo, o resumo, o gráfico e as comparações mostram apenas esse tipo de quebra. A perda usa o valor de reposição após somar os ajustes com sinal. O percentual usa as vendas do mesmo recorte. Nos filtros por grupo, subgrupo e produto, o percentual fica indisponível até haver apuração de vendas no mesmo nível. No detalhe, a quantidade preserva a unidade do ERP. CSV e Excel usam os filtros atuais. Para conferir a posição atual, abra **Consultar estoque atual por produto** e informe loja e código interno exato.

## Ciclo, giro, liquidez e análises

As cinco páginas abrem no último mês completo. Use **Filtrar resultados** para mudar loja, seção e datas; nada muda antes de **Realizar filtragem**. **Limpar filtros** volta à rede. Passe o cursor ou toque no ícone de informação para ver a fórmula. Os títulos dos painéis têm o mesmo ícone, com o que o painel mostra e como ler. Cada gráfico tem **Ver dados em tabela**. Nas tabelas, a unidade (R$, dias) aparece no cabeçalho ou no nome da linha, não em cada valor.

**Ciclo operacional e financeiro** mostra quantos dias a mercadoria fica em estoque, quanto tempo a venda leva para ser recebida e quanto tempo a empresa tem para pagar. Ciclo financeiro positivo indica que a empresa paga antes de receber. Negativo indica que recebe antes de pagar. O prazo contratado vem dos vencimentos; o efetivo, das baixas.

A **Linha do tempo média de uma compra** começa no dia 0, com a chegada da mercadoria, e marca em ordem o pagamento ao fornecedor, a venda e o recebimento. As duas faixas abaixo cobrem o mesmo intervalo: **Onde está o dinheiro da compra** separa o tempo em estoque do tempo a receber; **Quem paga por esse tempo** separa o prazo dado pelo fornecedor do período coberto pela empresa.

**Giro de estoque** permite abrir seção, grupo e subgrupo, buscar produtos e exportar para Excel. Em **Situação**, escolha itens com estoque e sem venda ou com estoque negativo. As metas de giro e de prazo são cadastradas em **Metas operacionais**.

**Liquidez** usa os saldos contábeis no fim do mês, somente para a rede. **Provisório** significa que o ERP não comprova o fechamento. Escolha dois meses para comparar.

**Análise horizontal** compara dois períodos livres. A tela avisa quando as durações são diferentes. Aumento ou queda não significa resultado bom ou ruim.

**Análise vertical** mostra a participação de cada seção, grupo, subgrupo ou produto e a curva ABC. Escolha **Seção**, **Grupo** e **Subgrupo** em ordem, ou digite o nome em **Localizar** (por exemplo, `arroz 5kg`) para ir direto. O filtro vale para toda a página. **Mostrar por** troca o nível da tabela sem mudar o filtro. A classificação é a do cadastro atual do ERP: se um produto mudou de seção depois da venda, a soma dos grupos pode diferir um pouco do valor da seção. Os limites das classes podem ser alterados em **Distribuição das classes** e valem para todos os usuários.

Quando um aviso informar saldos negativos no estoque, corrija-os no ERP: eles reduzem o estoque médio e o prazo de estocagem.

## Usuários, auditoria e aparência

Qualquer conta ativa pode cadastrar e editar usuários. Só o administrador ativa ou desativa contas e altera a conta de outro administrador. Em **Novo usuário**, informe nome, nome de usuário, perfil e senha padrão; o e-mail é opcional. A pessoa troca essa senha no primeiro acesso. A lista tem busca e filtro de situação, e **Ver** mostra os dados da conta e o último acesso.

Não há exclusão definitiva, para não perder o autor das operações antigas. **Desativar** pede confirmação: a pessoa sai do sistema na hora, e o histórico dela continua guardado. A conta cadastrada terá acesso completo; o perfil identifica a função e não limita as telas. A própria conta e a última conta ativa possuem proteção contra desativação acidental.

Esqueceu a senha? Peça ao administrador. Em **Administração**, ele clica em **Redefinir senha** na linha da pessoa e informa uma senha padrão, com pelo menos 6 caracteres. A pessoa sai de todos os aparelhos, entra com ela e cria a própria senha antes de continuar. Só o administrador vê esse botão.

Em **Administração → Auditoria**, confira autor, data, operação e registro. **Ver alterações** mostra os dados anteriores e posteriores disponíveis. A exclusão lógica conserva o histórico.

O tema acompanha o do computador ou celular até você escolher outro no ícone de sol ou lua. No celular, os atalhos no rodapé abrem Vendas, Metas, Quebras e Despesas; **Menu** mostra todas as telas. Escape fecha o menu e devolve foco ao botão. Tabelas largas têm rolagem interna. O fluxo foi testado em Chromium; celular físico e leitores de tela permanecem sem aceite operacional.

## Atualizar dados

Em **Vendas, margens e rentabilidades**, o aviso ao lado do título informa quando o Solidus foi lido e, para hoje, de quanto em quanto tempo isso se repete. Exemplo: **Leitura do Solidus às 09:34:49, a cada 2 minutos**. Uma venda registrada depois desse horário aparece na leitura seguinte. Ao comparar com um relatório do Solidus, confira primeiro o horário dos dois.

Para não esperar, clique em **Atualizar vendas**. O BI relê no Solidus os dias e as lojas que estão na tela. O botão fica apagado, com o texto **Atualizando vendas…**, e só volta quando os valores novos aparecem. Isso vale também ao recarregar a página, em outra aba e para outra pessoa que esteja vendo os mesmos dias e lojas. Um dia leva poucos segundos; um mês, cerca de meio minuto. O período pode ter até 31 dias. Se o Solidus não responder, o BI tenta de novo sozinho; se ainda assim falhar, a tela avisa, mantém os valores anteriores e devolve o botão.

Ao consultar um recorte com dados ausentes, o aplicativo solicita a extração e atualiza a mesma página quando os dados chegam. Filtros e comparações permanecem selecionados. O processamento recente e o preenchimento do histórico também funcionam com o navegador fechado. Em **Integração**, veja conexão, atualização automática e cobertura histórica. Use **Configurações avançadas** para alterar o intervalo, consultar a fila ou recuperar falhas.

Cobertura, idade das leituras, última execução, verificação de conexão e disponibilidade do worker são informações diferentes. Uma execução concluída não comprova um mês inteiro. Processamento indisponível mantém solicitações na fila. Interrupções preservam lotes concluídos; falhas definitivas oferecem **Tentar novamente**. Dias sem leitura são lacunas no gráfico e não vendas zero; zero só é publicado após extração concluída sem vendas elegíveis.

## Indicadores e referências

Em **Metas da operação → Metas operacionais**, use **Editar** para mudar o valor, a seção ou a competência. Ao salvar em outro mês, a página abre a nova competência. As exclusões pedem confirmação e registram o histórico de auditoria. **Gerenciar indicadores** permite renomear ou arquivar indicadores. Para acompanhar quebras, selecione **Quebra visível sobre vendas** ou **Quebra invisível sobre vendas** e use a unidade percentual. A página de quebras cruza cada meta com a mesma loja, seção e competência.

Em **Referências do setor**, pesquise assunto, nome, alias ou publicação, sem diferenciar caixa e acentos. Vários termos precisam aparecer no registro; partes das palavras também são aceitas. Filtre organização, categoria, ano e tipo. Abra **Metodologia e proveniência** para conferir a base e siga o link da fonte oficial. O catálogo é local e funciona sem consultar os sites externos a cada busca.

As referências pertinentes também aparecem sob o valor da meta. **Usar valor como sugestão** exige confirmar equivalência e apenas preenche o formulário, sem salvar ou sobrescrever a meta. Médias históricas e observações setoriais não são recomendações oficiais. FLVO inclui ovos; a referência de perdas dessa seção não vira meta automática de quebra ERP. Registrar publicação ou revisão preserva a original, autoria e histórico. A margem bruta de 31% não é atribuída à ABRAS/APAS.
