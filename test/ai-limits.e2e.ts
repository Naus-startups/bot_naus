import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { AiService } from '../src/ai/ai.service.js';
import { AiError } from '../src/ai/ai.types.js';
import { MENU_TEXT } from '../src/ai/programmed.js';
import { type Harness, newPhone, startHarness, until, waMessage } from './harness.ts';

let h: Harness;
let defaults: Harness['env'];
beforeAll(async () => {
  h = await startHarness('ai_limits');
  defaults = { ...h.env };
});
afterAll(() => h?.close());
beforeEach(async () => {
  h.reset();
  Object.assign(h.env, defaults);
  h.provider.trainsOnData = false;
  await h.prisma.aiCall.deleteMany();
});

const request = { instructions: '', history: [{ role: 'customer' as const, text: 'Olá' }] };
const ask = (conversationId: string = randomUUID()) =>
  h.get(AiService).generate(request, { conversationId, simulated: false });

it('no nível gratuito, mensagens de clientes reais nunca chegam à IA', async () => {
  h.provider.trainsOnData = true;
  const phone = newPhone();
  await h.receive(waMessage(phone, 'Olá'));
  await until(() => expect(h.sentTo(phone)).toEqual([MENU_TEXT]));
  // Uma mensagem simulada na mesma conversa levaria o histórico real atrás.
  await h.receive(waMessage(phone, 'Que serviços oferecem?', { id: `wamid.sim.${randomUUID()}` }));
  await until(() => expect(h.sentTo(phone)).toHaveLength(2));
  expect(h.generate).not.toHaveBeenCalled();
  expect(await h.prisma.aiCall.count()).toBe(0);
});

it('no nível gratuito, as mensagens do simulador chegam à IA', async () => {
  h.provider.trainsOnData = true;
  const phone = newPhone();
  await h.receive(waMessage(phone, 'Olá', { id: `wamid.sim.${randomUUID()}` }));
  await until(() => expect(h.sentTo(phone)).toEqual(['Resposta da IA']));
});

it('retira dados pessoais do que envia para a IA, mas guarda o original', async () => {
  const phone = newPhone();
  await h.receive(waMessage(phone, 'O meu email é ana@mail.com'));
  await until(() => expect(h.generate).toHaveBeenCalled());
  expect(h.generate.mock.calls[0]![0].history[0]!.text).toBe('O meu email é [email]');
  expect((await h.messagesOf(phone))[0]!.text).toContain('ana@mail.com');
  await until(() => expect(h.sentTo(phone)).toHaveLength(1));
});

it('pedidos em paralelo não ultrapassam o limite diário', async () => {
  h.env.AI_MAX_PER_DAY = 3;
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => ask()));
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
  expect(h.generate).toHaveBeenCalledTimes(3);
});

it('aplica os limites por minuto, por conversa e de tokens', async () => {
  h.env.AI_MAX_PER_MINUTE = 1;
  await ask('c1');
  await expect(ask('c2')).rejects.toMatchObject({ code: 'quota', retryable: true });
  h.env.AI_MAX_PER_MINUTE = 100;
  h.env.AI_MAX_PER_CONVERSATION_DAY = 1;
  await expect(ask('c1')).rejects.toMatchObject({ code: 'quota', retryable: false });
  h.env.AI_MAX_TOKENS_PER_DAY = 15;
  await expect(ask('c3')).rejects.toMatchObject({ code: 'quota', retryable: false });
  expect(h.generate).toHaveBeenCalledTimes(1);
});

it('faz uma pausa após um limite da Google e desiste se continuar', async () => {
  h.generate.mockRejectedValue(new AiError('rate_limited', 'x', true));
  await expect(ask()).rejects.toMatchObject({ code: 'rate_limited' });
  await expect(ask()).rejects.toMatchObject({ code: 'quota', retryable: true });
  expect(h.generate).toHaveBeenCalledTimes(1);
  const row = { conversationId: 'x', provider: 'test', model: 'm', outcome: 'RATE_LIMITED' as const };
  await h.prisma.aiCall.createMany({ data: [row, row] });
  await expect(ask()).rejects.toMatchObject({ code: 'quota', retryable: false });
});

it('mostra o consumo sem conteúdo', async () => {
  await ask();
  const { body } = await h.adminApi('get', '/ai/usage').expect(200);
  expect(body).toMatchObject({
    realCustomersAllowed: true,
    days: [{ requests: 1, ok: 1, errors: 0, inputTokens: 10, outputTokens: 5 }],
  });
  await h.http().get('/admin/ai/usage').expect(401);
});
