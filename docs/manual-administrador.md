# Manual de administração

## Política de acesso

Toda conta ativa possui acesso completo, incluindo dados financeiros, as quatro lojas, usuários, integração e auditoria. O perfil identifica a função e não restringe as telas. As exceções são redefinir a senha de outra pessoa, ativar ou desativar contas e cadastrar ou alterar um administrador, que exigem o perfil `administrador_ti`.

Os perfis são **Administrador (TI)**, **Diretoria** e **Gerente de loja**.

Mantenha uma conta por pessoa. A desativação encerra as sessões, e a conta inativa não entra. Senhas não aparecem nas listagens nem na auditoria.

## Cadastro de usuários

Em **Administração**, cada conta pode ser cadastrada, vista e editada. Ativar e desativar cabe só ao administrador. Campos: nome, nome de usuário, e-mail opcional, perfil e, no cadastro, senha padrão de pelo menos 6 caracteres.

- A conta nova ou com senha redefinida fica com `mustChangePassword` ligado. Enquanto isso, o servidor recusa as APIs privadas com `PASSWORD_CHANGE_REQUIRED` e as páginas levam a `/trocar-senha`.
- A troca exige a senha padrão, uma nova senha diferente dela e a confirmação. Ao concluir, as outras sessões abertas com a senha padrão são encerradas.
- Contas que já existiam não foram obrigadas a trocar a senha.
- Não há exclusão definitiva: a auditoria depende da conta. Use **Desativar**.
- O sistema impede desativar a própria conta, a última conta ativa e deixar o sistema sem administrador ativo.
- A edição grava na auditoria só os campos alterados. **Último acesso** vem do registro de login da auditoria.

Use uma senha padrão diferente para cada pessoa e entregue por um meio seguro.

## Instalação e atualização

Siga a instalação do [README](../README.md). Se não existir nenhuma conta, execute `./scripts/Provisionar-Administrador.ps1`, que pede nome, nome de usuário e senha sem mostrá-la. O script recusa criar outra conta quando já existe uma; as demais são cadastradas pela tela.

Antes de aplicar migrations em um banco com dados, execute `npm run db:backup`. Depois, `npm run db:migrate`. As migrations mais recentes trazem um `rollback.sql` na própria pasta; volte primeiro à versão anterior do sistema e só então execute o rollback.

Desfazer `202612230002_password_change_required` apaga a informação de quem ainda precisa trocar a senha.

## Despesas e recorrências

A conta ativa pode lançar, editar e excluir logicamente. Centros de custo são textos administrativos. Conferir a prévia, competência, total e ausência de duplicidade antes de salvar. Informações de pagamento pertencem ao lançamento; modelos mensais geram apenas pendências.

A geração é manualmente acionada pela interface, até 12 competências por vez. Não há scheduler de recorrências em execução. Pausa e encerramento não apagam despesas já lançadas. Reexecução respeita exclusões lógicas. Revisões de modelo só podem iniciar em competência futura; despesas já geradas mantêm o snapshot e podem ser editadas individualmente com auditoria.

## Integração com o ERP

O Oracle é somente leitura. Metas, despesas, rateios, modelos e auditoria ficam apenas no PostgreSQL do Salina BI.

O worker lê o ERP em lotes de até quatro dias, com três tentativas em falhas temporárias e espera de 30 e 60 segundos. Falhas definitivas podem ser retomadas em **Integração**. Cada lote grava dados, cobertura e auditoria juntos, ou nada. Uma trava no banco impede dois workers ao mesmo tempo, e `npm run dev` e `npm start` já iniciam um.

Uma leitura concluída não equivale à homologação contábil, e indisponível não significa zero.

## Auditoria

A auditoria registra autor, momento, operação e os dados alterados. Consultas a telas privadas também são registradas. Nunca acrescente senha, hash ou token a esses registros.

## Testes

Use somente o banco de QA, na porta 15433. Os testes gravam dados fictícios e recusam outros destinos. Nunca aponte testes para o banco em uso.

## Recuperação e troca de senha

Contas com perfil `administrador_ti` redefinem a senha de outra pessoa em **Administração → Redefinir senha**. As sessões dela são encerradas, o bloqueio por tentativas é liberado e a auditoria registra `password_reset` com autor e horário, sem a senha. Entregue a senha por um meio seguro; a pessoa é obrigada a trocá-la ao entrar.

A redefinição depende do perfil porque quem redefine a senha de alguém consegue entrar no lugar dessa pessoa. Pelo mesmo motivo, só um administrador cadastra ou altera outro.

O administrador não redefine a própria senha por ali. Por isso, mantenha pelo menos dois administradores ativos.

O usuário conectado pode alterar a própria senha pelo nome/avatar no canto superior direito. São exigidas senha atual, nova senha de pelo menos 6 caracteres e confirmação; senhas não são persistidas em rascunhos ou auditoria. As sessões existentes são preservadas, exceto na troca obrigatória.

## Compras e referências

A página de Compras é uma calculadora por produto: não salva cenários nem emite pedidos. O custo vindo do ERP só entra no cálculo depois de conferido.

Referências do setor são imutáveis. Uma correção exige novo registro, com fonte, ano dos dados e autoria.
