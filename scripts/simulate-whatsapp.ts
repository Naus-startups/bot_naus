// Envia uma mensagem simulada, assinada como a Meta faria, à API local.
// Uso: npm run simulate -- "Olá" [número]
import { createHmac, randomUUID } from 'node:crypto';

process.loadEnvFile();
const { WHATSAPP_APP_SECRET, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_MODE, PORT = '3002' } = process.env;
if (WHATSAPP_MODE === 'live') throw new Error('Em modo live o simulador faria envios reais.');
if (!WHATSAPP_APP_SECRET) throw new Error('Falta WHATSAPP_APP_SECRET no .env');

const [text = 'Olá, que serviços oferecem?', phone = '244900000001'] = process.argv.slice(2);
const body = JSON.stringify({
  object: 'whatsapp_business_account',
  entry: [
    {
      id: '0',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: { phone_number_id: WHATSAPP_PHONE_NUMBER_ID },
            contacts: [{ wa_id: phone, profile: { name: 'Cliente Simulado' } }],
            messages: [
              {
                id: `wamid.sim.${randomUUID()}`,
                from: phone,
                timestamp: String(Math.floor(Date.now() / 1000)),
                type: 'text',
                text: { body: text },
              },
            ],
          },
        },
      ],
    },
  ],
});

const response = await fetch(`http://127.0.0.1:${PORT}/webhooks/whatsapp`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-hub-signature-256': `sha256=${createHmac('sha256', WHATSAPP_APP_SECRET).update(body).digest('hex')}`,
  },
  body,
});
console.log(response.status, await response.text());
