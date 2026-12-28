import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { HANDOFF_TEXT, MEDIA_TEXT, MENU_TEXT } from '../src/ai/programmed.js';
import { ChannelSendError } from '../src/channels/channel.types.js';
import { type Harness, newPhone, settle, startHarness, until, waMessage } from './harness.ts';

/** Configuração do lançamento: sem fornecedor de IA. */
let h: Harness;
beforeAll(async () => {
  h = await startHarness('programmed', { ai: false });
});
afterAll(() => h?.close());
beforeEach(() => h.reset());

const sent = (phone: string, count: number) => until(() => expect(h.sentTo(phone)).toHaveLength(count));

it('atende um cliente do menu até à equipa, sem IA', async () => {
  const phone = newPhone();
  await h.receive(waMessage(phone, 'Olá'));
  await sent(phone, 1);
  await h.receive(waMessage(phone, '1'));
  await sent(phone, 2);
  await h.receive(waMessage(phone, '5'));
  await sent(phone, 3);
  expect(h.sentTo(phone)).toEqual([MENU_TEXT, expect.stringContaining('websites'), HANDOFF_TEXT]);
  const { id, mode } = await h.conversationOf(phone);
  expect(mode).toBe('WAITING_HUMAN');

  await h.adminApi('post', `/conversations/${id}/messages`).send({ text: 'Boa tarde!', clientId: randomUUID() }).expect(202);
  await sent(phone, 4);
  expect(h.generate).not.toHaveBeenCalled();
  expect(await h.prisma.aiCall.count()).toBe(0);
  const automatic = (await h.messagesOf(phone)).filter((m) => m.author === 'AI');
  expect(automatic.every((m) => m.source === 'programmed')).toBe(true);
});

it('um pedido de atendimento não se perde em mensagens seguidas', async () => {
  const phone = newPhone();
  await h.receive(waMessage(phone, 'Quero falar com uma pessoa'), waMessage(phone, 'por favor'));
  await sent(phone, 1);
  expect(h.sentTo(phone)).toEqual([HANDOFF_TEXT]);
});

it('explica que não abre áudios', async () => {
  const phone = newPhone();
  await h.receive(waMessage(phone, '', { type: 'audio', text: undefined, audio: { id: '1' } }));
  await sent(phone, 1);
  expect(h.sentTo(phone)).toEqual([MEDIA_TEXT]);
});

it('uma resposta que falha, no envio ou na entrega, chama a equipa', async () => {
  const [a, b] = [newPhone(), newPhone()];
  h.send.mockRejectedValueOnce(new ChannelSendError('rejected', 'token inválido'));
  await h.receive(waMessage(a, 'Olá'));
  await until(async () => expect((await h.conversationOf(a)).mode).toBe('WAITING_HUMAN'));

  await h.receive(waMessage(b, 'Olá'));
  await until(async () => expect((await h.messagesOf(b)).at(-1)?.status).toBe('SENT'));
  await h.status((await h.messagesOf(b)).at(-1)!.externalId!, 'failed');
  await until(async () => expect((await h.conversationOf(b)).mode).toBe('WAITING_HUMAN'));
});

it('apaga todos os dados de um contacto a pedido, e só os dele', async () => {
  const [a, b] = [newPhone(), newPhone()];
  await h.receive(waMessage(a, 'Quanto custa um site?'), waMessage(b, 'Olá'));
  await sent(a, 1);
  await sent(b, 1);
  await settle();
  const { contactId } = await h.prisma.contactIdentity.findFirstOrThrow({ where: { phone: a } });
  await h.http().delete(`/admin/contacts/${contactId}`).expect(401);
  await h.adminApi('delete', `/contacts/${contactId}`).expect(204);
  await h.adminApi('delete', `/contacts/${contactId}`).expect(404);
  expect(await h.messagesOf(a)).toHaveLength(0);
  expect(await h.prisma.lead.count({ where: { contactId } })).toBe(0);
  expect(await h.messagesOf(b)).toHaveLength(2);
});

it('serve o painel com cabeçalhos de segurança e sem dados', async () => {
  for (const path of ['/inbox', '/inbox/inbox.js', '/inbox/inbox.css']) {
    const { headers } = await h.http().get(path).expect(200);
    expect(headers['content-security-policy']).toContain("script-src 'self'");
    expect(headers['x-frame-options']).toBe('DENY');
    expect(headers['x-powered-by']).toBeUndefined();
  }
  expect((await h.adminApi('get', '/conversations')).headers['cache-control']).toBe('no-store');
});
