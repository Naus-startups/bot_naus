# Verificações na Meta

Para preencher por quem gere as contas da NAUS Digital. Anotar só o estado: **OK**, **Falta** ou **Não sei**.

**Nunca escrever aqui tokens, palavras-passe, o App Secret ou o Verify token.** Os nomes dos menus podem variar.

## 1. Portefólio empresarial (business.facebook.com > Definições)

| Verificar | Estado |
|---|---|
| Tenho controlo total do portefólio | |
| Há pelo menos um segundo administrador | |
| Todos os administradores usam autenticação de dois fatores | |
| Estado da verificação da empresa, em Centro de Segurança (verificada, pendente, por iniciar) | |
| Não há restrições nem avisos em Qualidade da conta | |

## 2. Aplicação (developers.facebook.com > As minhas apps)

| Verificar | Estado |
|---|---|
| A aplicação pertence ao portefólio da NAUS Digital | |
| Modo da aplicação (desenvolvimento ou publicada) | |
| O produto WhatsApp está adicionado | |
| URL da política de privacidade preenchido | |
| Não há ações obrigatórias nem alertas pendentes | |

## 3. WhatsApp

| Verificar | Estado |
|---|---|
| A conta WhatsApp Business (WABA) está no portefólio certo e ligada à aplicação | |
| Estado do número (ligado, pendente, restringido) | |
| Nome de apresentação aprovado | |
| Onde o número é usado hoje: app WhatsApp Business no telemóvel, Cloud API ou ambas | |
| Classificação de qualidade e limite de mensagens | |
| Método de pagamento configurado | |
| Existe um número de teste | |

**Atenção:** se o número ainda é usado na app do telemóvel, não o migrar sem planear. A equipa pode perder o acesso pela app.

## 4. Permissões e utilizador do sistema

| Verificar | Estado |
|---|---|
| Nível de acesso de `whatsapp_business_messaging` | |
| Nível de acesso de `whatsapp_business_management` | |
| Existe um utilizador do sistema com acesso à aplicação e à WABA | |
| Validade do token atual (só a data) | |

## 5. Webhook existente

O projeto `Naus-main` já tem um webhook em `/whatsapp/webhook`. O deste projeto é `/webhooks/whatsapp`.

| Verificar | Estado |
|---|---|
| Para que endereço aponta hoje o Callback URL (só o domínio e o caminho) | |
| Esse endereço está a funcionar e a receber mensagens reais | |
| O campo `messages` está subscrito | |
| Versão da API indicada | |

**Não alterar ainda o Callback URL.** Se o atual estiver em uso, a mudança desliga-o.

## 6. Instagram e Facebook (para mais tarde)

| Verificar | Estado |
|---|---|
| A conta de Instagram é profissional | |
| A Página do Facebook está no portefólio e tenho controlo total | |
| O acesso às mensagens está permitido nas definições do Instagram | |
| O painel exige App Review ou Advanced Access para responder a clientes reais | |

## Onde guardar os segredos

Só no ambiente do servidor ou num gestor de palavras-passe. Esta pasta está no OneDrive, por isso os segredos reais não devem ir para o `.env` local.
