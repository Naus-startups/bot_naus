import { GoogleGenAI } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import { GeminiProvider } from './gemini.provider.js';

const valid = { reply: 'Olá!', handoff: false, handoffReason: null, lead: null };
const request = {
  instructions: 'regras',
  history: [
    { role: 'customer' as const, text: 'Oi' },
    { role: 'business' as const, text: 'Olá' },
    { role: 'customer' as const, text: 'Sites?' },
  ],
};

/** SDK verdadeiro com a rede simulada: valida o pedido e a leitura da resposta sem gastar quota. */
function setup(respond: () => Response) {
  const fetch = vi.fn(async (_input: unknown, _init?: RequestInit) => respond());
  const client = new GoogleGenAI({ apiKey: 'teste', httpOptions: { fetch: fetch as unknown as typeof globalThis.fetch } });
  return { fetch, provider: new GeminiProvider(client, 'gemini-3.1-flash-lite', 'free') };
}
const interaction = (text: string, status = 'completed') =>
  Response.json({
    id: 'i1',
    object: 'interaction',
    model: 'gemini-3.1-flash-lite',
    status,
    created: '2026-12-28T00:00:00Z',
    updated: '2026-12-28T00:00:00Z',
    steps: text ? [{ type: 'model_output', content: [{ type: 'text', text }] }] : [],
    usage: { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 5 },
  });

describe('GeminiProvider', () => {
  it('faz um pedido no formato certo e devolve resposta e consumo', async () => {
    const { fetch, provider } = setup(() => interaction(JSON.stringify(valid)));
    expect(await provider.generate(request)).toEqual({ reply: valid, usage: { inputTokens: 100, outputTokens: 25 } });
    const [input, init] = fetch.mock.calls[0]!;
    const body = JSON.parse(input instanceof Request ? await input.clone().text() : String(init!.body));
    expect(body).toMatchObject({
      model: 'gemini-3.1-flash-lite',
      system_instruction: 'regras',
      store: false,
      input: [
        { type: 'user_input', content: [{ type: 'text', text: 'Oi' }] },
        { type: 'model_output', content: [{ type: 'text', text: 'Olá' }] },
        { type: 'user_input' },
      ],
      response_format: { mime_type: 'application/json' },
    });
  });

  it('só o nível pago é aceite para clientes reais', () => {
    const client = new GoogleGenAI({ apiKey: 'x' });
    expect(new GeminiProvider(client, 'm', 'free').trainsOnData).toBe(true);
    expect(new GeminiProvider(client, 'm', 'paid').trainsOnData).toBe(false);
  });

  it.each([
    ['resposta cortada', () => interaction('{"reply":"Ol', 'incomplete'), 'invalid_output', false],
    ['resposta vazia ou bloqueada', () => interaction(''), 'invalid_output', false],
    ['fora do esquema', () => interaction('{"reply":1}'), 'invalid_output', false],
    ['quota', () => Response.json({ error: { message: 'x' } }, { status: 429 }), 'rate_limited', true],
    ['falha do servidor', () => Response.json({ error: { message: 'x' } }, { status: 503 }), 'unavailable', true],
    ['chave inválida', () => Response.json({ error: { message: 'x' } }, { status: 403 }), 'rejected', false],
    [
      'sem ligação',
      () => {
        throw new TypeError('fetch failed');
      },
      'unavailable',
      true,
    ],
  ] as const)('%s, sem repetições escondidas', async (_name, respond, code, retryable) => {
    const { fetch, provider } = setup(respond);
    await expect(provider.generate(request)).rejects.toMatchObject({ code, retryable });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
