# Notificação por e-mail (Google Apps Script)

O CPC é um site estático; quem envia o e-mail é um pequeno script na sua conta Google
(gratuito, até 100 e-mails por dia, enviados do seu próprio Gmail).

**Como funciona:** cada alteração de compra ou baixa entra numa fila **única**, de todos os
usuários juntos. A primeira operação, de quem quer que seja, abre a janela de **6 horas**; ao fim
dela, tudo o que foi feito no período sai num **único resumo**, com o responsável por cada operação,
e a fila recomeça vazia. Operações de **produção** vão para os usuários marcados com "Recebe e-mail";
as de **homologação** saem num e-mail separado, **só para o administrador** (`ADMIN`). Para enviar
antes, rode `enviarAgora` no editor; para ver um exemplo só na sua caixa, rode `simularParaMim`.
Para mudar o intervalo, altere `JANELA_HORAS`.

**Depois de alterar o `Code.gs`:** em **Implantar → Gerenciar implantações**, edite a implantação e
escolha **Nova versão**. Sem isso, o app da Web continua rodando a versão anterior. O endereço
(`EMAIL_HOOK`) não muda.

1. Acesse https://script.google.com e clique em **Novo projeto**.
2. Apague o conteúdo e cole o arquivo `Code.gs` desta pasta. Salve (nome: "CPC e-mail").
3. No menu de funções, escolha **conferirDestinatarios** e clique em **Executar**. Autorize o
   acesso (enviar e-mail, gatilhos e leitura do Firestore). O registro mostra quem recebe os
   resumos. Para ver um e-mail de exemplo, rode **simularParaMim**.
4. Clique em **Implantar → Nova implantação → Tipo: App da Web**:
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
5. Copie a **URL do app da Web** (termina em `/exec`) e envie para configurar no CPC
   (constante `EMAIL_HOOK` em `src/index.html`).

**Quem recebe:** os usuários ativos marcados com "Recebe e-mail" no menu **Usuários** do CPC
(cadastro da produção), só para a produção. Não é preciso mexer no script para incluir ou tirar destinatários.
O script lê esse cadastro com a sua conta (dona do projeto Firebase); `DESTINATARIOS` só é
usado se a leitura falhar.

Copie também o arquivo `appsscript.json` (no editor: Configurações do projeto → marque
"Mostrar arquivo de manifesto appsscript.json" e substitua o conteúdo), que declara as
permissões de e-mail, gatilhos e leitura do Firestore.
