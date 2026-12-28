# NAUS AI Assistant

Backend do atendimento ao cliente da NAUS Digital: um só motor de IA e uma só base de conhecimento para WhatsApp, Instagram e Messenger.

**Estado:** versão de lançamento sem IA preparada, por aprovar e publicar. WhatsApp **simulado** por defeito (nada é enviado para a Meta). Instagram e Messenger têm apenas o adaptador, desligado.

## Arrancar

Requer Node 24.11+ e Docker.

```bash
npm install
cp .env.example .env      # preencher ADMIN_TOKEN, WHATSAPP_VERIFY_TOKEN e WHATSAPP_APP_SECRET com valores inventados
npm run infra:up          # PostgreSQL (55432) e Redis (56379), só nesta máquina
npm run db:migrate
npm run dev               # http://localhost:3002/health
npm run simulate -- "Olá, que serviços oferecem?"
```

## Inteligência artificial

Fornecedor único: **Google Gemini API**. Por defeito está desligada (`AI_PROVIDER=programmed`) e respondem as mensagens programadas de `src/ai/programmed.ts`.

Para testar o Gemini: criar uma chave em aistudio.google.com, num projeto **sem faturação**, e definir no `.env` `AI_PROVIDER=gemini` e `GEMINI_API_KEY`.

O Gemini só funciona em desenvolvimento, com mensagens do simulador e dados fictícios. **Clientes reais recebem sempre respostas programadas:** em produção, ou com `WHATSAPP_MODE=live`, a aplicação não arranca se `AI_PROVIDER` for `gemini` ou se `GEMINI_API_KEY` estiver preenchida.

- **Porquê:** no nível gratuito a Google usa os conteúdos para melhorar produtos e proíbe dados pessoais. A Meta também proíbe usar dados do WhatsApp para treinar modelos.
- **Nível pago:** bloqueado em `src/config/env.ts` até haver aprovação expressa. Uma chave de um projeto com faturação gera custos mesmo com `GEMINI_TIER=free`.
- **Dados pessoais:** emails, números, contas e documentos são retirados antes de cada pedido. Nomes e moradas em texto livre não são detetados.
- **Quotas:** `AI_MAX_*` limita pedidos por minuto, por dia, por conversa e tokens por dia. Ao atingir um limite, respondem as mensagens programadas.
- **Consumo:** `GET /admin/ai/usage`.

Testes: `npm test` (precisa de `infra:up`), ou `npm run test:unit` e `npm run test:e2e`. Nunca chamam a Meta nem a Gemini API.

## Painel da equipa

`/inbox`, com o `ADMIN_TOKEN`. Mostra as conversas que precisam de resposta e permite responder, assumir ou devolver ao automático. Não envia avisos: tem de estar aberto. Áudios, imagens e ficheiros não são guardados nem mostrados.

## Produção

O `Dockerfile` cria a imagem; as variáveis vêm do ambiente do servidor. Correr `npx prisma migrate deploy` antes de cada versão. O PostgreSQL e o Redis têm de ser próprios, privados e persistentes, e o Redis com `maxmemory-policy noeviction`.

Para envio real: `NODE_ENV=production`, `WHATSAPP_MODE=live`, `WHATSAPP_ACCESS_TOKEN`, e o App Secret e Phone number ID verdadeiros. Paragem de emergência: `PATCH /admin/channels/WHATSAPP` com `{ "autoReply": false }` (a equipa continua a poder responder) ou `{ "enabled": false }` (nada sai).

Ver [docs/relatorio-pre-lancamento.md](docs/relatorio-pre-lancamento.md).

## Fluxo de uma mensagem

1. `whatsapp/` valida a assinatura, traduz o evento para o formato comum e põe-no na fila `inbound`. Só então confirma à Meta.
2. `messaging/inbound` guarda contacto, conversa e mensagem.
3. `messaging/reply` espera `REPLY_DELAY_MS`, para juntar mensagens seguidas, e gera a resposta (programada ou, em testes, da IA).
4. `messaging/outbound` envia pelo adaptador do canal e regista o resultado.

## Regras importantes

- **Sem duplicados:** cada mensagem recebida é única por canal e ID, e só pode ter uma resposta. Um envio de resultado incerto fica `UNKNOWN` e não é repetido.
- **Modos da conversa:** `AI`, `WAITING_HUMAN` (pediu-se uma pessoa, IA em pausa) e `HUMAN` (a equipa assumiu).
- **Contactos:** só se juntam sozinhos por identificadores da plataforma. Entre canais, a união é feita por um humano.
- **Falha de envio:** a conversa passa a `WAITING_HUMAN`, para a equipa a ver.
- **Janela de resposta:** fora das 24 horas nada é enviado.
- **Canal desligado:** as mensagens continuam a ser guardadas, mas nada é enviado.

## API de administração

Cabeçalho `Authorization: Bearer <ADMIN_TOKEN>`.

| Método e caminho | Função |
|---|---|
| `GET /admin/conversations?channel=&mode=&before=` | Caixa de entrada |
| `GET /admin/conversations/:id?beforeSeq=` | Conversa e mensagens |
| `POST /admin/conversations/:id/messages` | Responder: `{ text, clientId }`, com `clientId` UUID novo por mensagem |
| `POST /admin/conversations/:id/takeover` | Assumir a conversa |
| `POST /admin/conversations/:id/release` | Devolver à IA |
| `POST /admin/contacts/:id/merge` | Unir contactos: `{ sourceId }` |
| `DELETE /admin/contacts/:id` | Apagar um contacto e todo o seu histórico (irreversível) |
| `GET /admin/leads`, `PATCH /admin/leads/:id` | Leads |
| `GET /admin/channels`, `PATCH /admin/channels/:canal` | Ligar ou desligar: `{ enabled, autoReply }` |

## Acrescentar

- **Um canal:** implementar `ChannelAdapter` (`src/channels/channel.types.ts`) e um webhook que ponha eventos na fila.
- **Um fornecedor de IA:** implementar `AiProvider` (`src/ai/ai.types.ts`) e registá-lo em `src/ai/ai.module.ts` e `src/config/env.ts`.

Antes de ligar à Meta: [docs/checklist-meta.md](docs/checklist-meta.md).
