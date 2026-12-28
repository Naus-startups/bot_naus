import { afterEach, expect, it, vi } from 'vitest';
import type { Env } from '../config/env.js';
import { WhatsAppAdapter } from './whatsapp.adapter.js';

const live = {
  WHATSAPP_MODE: 'live',
  WHATSAPP_ACCESS_TOKEN: 'token-secreto',
  WHATSAPP_GRAPH_VERSION: 'v26.0',
  WHATSAPP_PHONE_NUMBER_ID: '111',
} as Env;
const phone = { phone: '244900000001', userId: 'AO.1' };

function setup(respond: () => Response, env = live) {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => respond());
  vi.stubGlobal('fetch', fetch);
  return { fetch, adapter: new WhatsAppAdapter(env) };
}
afterEach(() => vi.unstubAllGlobals());

const fails = (status: number, code?: number) => () =>
  Response.json({ error: { code, message: 'para 244900000001' } }, { status });
const network = (code?: string) => () => {
  throw Object.assign(new TypeError('fetch failed'), { cause: { code } });
};

it('envia para o número pela Cloud API', async () => {
  const { fetch, adapter } = setup(() => Response.json({ messages: [{ id: 'wamid.1' }] }));
  expect(await adapter.sendText(phone, 'Olá')).toEqual({ externalId: 'wamid.1' });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe('https://graph.facebook.com/v26.0/111/messages');
  expect(init.headers).toMatchObject({ authorization: 'Bearer token-secreto' });
  expect(JSON.parse(String(init.body))).toEqual({
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: '244900000001',
    type: 'text',
    text: { body: 'Olá', preview_url: false },
  });
});

it('usa o ID quando o cliente não tem número visível', async () => {
  const { fetch, adapter } = setup(() => Response.json({ messages: [{ id: 'wamid.1' }] }));
  await adapter.sendText({ phone: null, userId: 'AO.1' }, 'Olá');
  const body = JSON.parse(String(fetch.mock.calls[0]![1].body));
  expect(body).toMatchObject({ recipient: 'AO.1' });
  expect(body).not.toHaveProperty('to');
});

it.each([
  ['limite de envio', fails(400, 130429), 'retryable'],
  ['HTTP 429', fails(429), 'retryable'],
  ['sem ligação', network('ENOTFOUND'), 'retryable'],
  ['ligação cortada a meio', network('ECONNRESET'), 'unknown'],
  ['erro do servidor', fails(500, 131000), 'unknown'],
  ['sem ID na resposta', () => Response.json({}), 'unknown'],
  ['token inválido', fails(401, 190), 'rejected'],
  ['janela fechada', fails(400, 131047), 'rejected'],
])('%s, sem dados do cliente nem token no erro', async (_name, respond, kind) => {
  const { fetch, adapter } = setup(respond);
  const error = await adapter.sendText(phone, 'Olá').catch((e: unknown) => e);
  expect(error).toMatchObject({ kind });
  expect((error as Error).message).not.toMatch(/244900000001|token-secreto/);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('em modo simulado não contacta a Meta', async () => {
  const { fetch, adapter } = setup(() => Response.json({}), { ...live, WHATSAPP_MODE: 'simulated' });
  expect((await adapter.sendText(phone, 'Olá')).externalId).toMatch(/^sim\./);
  expect(fetch).not.toHaveBeenCalled();
});

it('em modo live nenhuma mensagem conta como simulada', () => {
  expect(new WhatsAppAdapter(live).isSimulated('wamid.sim.1')).toBe(false);
});
