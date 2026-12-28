import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AiError } from '../src/ai/ai.types.js';
import { ChannelSendError } from '../src/channels/channel.types.js';
import { FAILURE_TEXT, HANDOFF_TEXT, MENU_TEXT } from '../src/ai/programmed.js';
import { type Harness, aiReply, newPhone, settle, startHarness, until, waMessage } from './harness.ts';

let h: Harness;
beforeAll(async () => {
  h = await startHarness('operations');
});
afterAll(() => h?.close());
beforeEach(() => h.reset());

const lastStatus = async (phone: string) => (await h.messagesOf(phone)).at(-1)?.status;

describe('atendimento humano', () => {
  it('quem pede uma pessoa é passado à equipa sem depender da IA', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Quero falar com uma pessoa'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    expect(h.send).toHaveBeenCalledExactlyOnceWith(expect.anything(), HANDOFF_TEXT);
    expect(h.generate).not.toHaveBeenCalled();
    expect((await h.conversationOf(phone)).mode).toBe('WAITING_HUMAN');

    await h.receive(waMessage(phone, 'Estão aí?'));
    await settle();
    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it('guarda o lead e passa à equipa quando a IA o indica', async () => {
    const phone = newPhone();
    h.generate.mockResolvedValue(
      aiReply({ handoff: true, handoffReason: 'Orçamento', lead: { interest: 'Website', summary: 'Quer uma loja' } }),
    );
    await h.receive(waMessage(phone, 'Quero uma loja online'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    const conversation = await h.conversationOf(phone);
    expect(conversation).toMatchObject({ mode: 'WAITING_HUMAN', handoffReason: 'Orçamento' });
    const { body } = await h.adminApi('get', '/leads').expect(200);
    const lead = body.find((l: { conversationId: string }) => l.conversationId === conversation.id);
    expect(lead).toMatchObject({ interest: 'Website', status: 'NEW' });
    await h.adminApi('patch', `/leads/${lead.id}`).send({ status: 'CONTACTED' }).expect(200);
  });

  it('o humano responde, a IA fica em pausa e volta quando é devolvida', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    const { id } = await h.conversationOf(phone);
    const body = { text: 'Olá, daqui a equipa', clientId: randomUUID() };
    await Promise.all([1, 2, 3].map(() => h.adminApi('post', `/conversations/${id}/messages`).send(body).expect(202)));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    await settle();
    expect(h.send.mock.calls.filter((c) => c[1] === body.text)).toHaveLength(1);

    await h.receive(waMessage(phone, 'Obrigado'));
    await settle();
    expect(h.generate).toHaveBeenCalledTimes(1);

    await h.adminApi('post', `/conversations/${id}/release`).expect(200);
    await h.receive(waMessage(phone, 'Mais uma dúvida'));
    await until(() => expect(h.generate).toHaveBeenCalledTimes(2));
    await until(() => expect(h.sentTo(phone)).toHaveLength(3));
  });

  it('a resposta da IA não sai se um humano assumir enquanto ela pensa', async () => {
    const phone = newPhone();
    let release!: () => void;
    h.generate.mockImplementationOnce(async () => {
      await new Promise<void>((r) => (release = r));
      return aiReply();
    });
    await h.receive(waMessage(phone, 'Olá'));
    await until(() => expect(h.generate).toHaveBeenCalled());
    await h.adminApi('post', `/conversations/${(await h.conversationOf(phone)).id}/takeover`).expect(200);
    release();
    await settle();
    expect(h.sentTo(phone)).toEqual([]);
  });

  it('recusa respostas com a janela fechada', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Antiga', { timestamp: String(Math.floor(Date.now() / 1000) - 25 * 3600) }));
    await until(async () => expect(await h.messagesOf(phone)).toHaveLength(1));
    await h
      .adminApi('post', `/conversations/${(await h.conversationOf(phone)).id}/messages`)
      .send({ text: 'Olá', clientId: randomUUID() })
      .expect(409);
  });
});

describe('falhas', () => {
  it('repete a IA em erros temporários', async () => {
    const phone = newPhone();
    h.generate.mockRejectedValueOnce(new AiError('unavailable', 'ocupado', true));
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    expect(h.generate).toHaveBeenCalledTimes(2);
  });

  it('usa respostas programadas se a IA nunca responder e, sem solução, passa à equipa', async () => {
    const phone = newPhone();
    h.generate.mockRejectedValue(new AiError('unavailable', 'em baixo', true));
    await h.receive(waMessage(phone, 'Olá'));
    await until(() => expect(h.sentTo(phone)).toEqual([MENU_TEXT]));
    expect((await h.conversationOf(phone)).mode).toBe('AI');
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    await h.receive(waMessage(phone, 'xpto'));
    await until(() => expect(h.sentTo(phone)).toEqual([MENU_TEXT, FAILURE_TEXT]));
    expect((await h.conversationOf(phone)).mode).toBe('WAITING_HUMAN');
  });

  it('repete envios que garantidamente não saíram', async () => {
    const phone = newPhone();
    h.send.mockRejectedValueOnce(new ChannelSendError('retryable', 'limite'));
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    expect(h.send).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['unknown', 'UNKNOWN'],
    ['rejected', 'FAILED'],
  ] as const)('não repete envios com resultado %s', async (kind, status) => {
    const phone = newPhone();
    h.send.mockRejectedValue(new ChannelSendError(kind, 'erro'));
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe(status));
    await settle();
    expect(h.send).toHaveBeenCalledTimes(1);
  });

  it('não reenvia uma mensagem interrompida a meio do envio', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    const stuck = await h.prisma.message.create({
      data: {
        conversationId: (await h.conversationOf(phone)).id,
        channel: 'WHATSAPP',
        direction: 'OUTBOUND',
        author: 'AI',
        type: 'text',
        text: 'a meio',
        status: 'SENDING',
        sentAt: new Date(),
      },
    });
    await h.queue.outbound(stuck.id);
    await until(async () => expect(await lastStatus(phone)).toBe('UNKNOWN'));
    expect(h.send).toHaveBeenCalledTimes(1);
  });
});

describe('administração', () => {
  it('exige o token', async () => {
    for (const path of ['conversations', 'channels', 'leads']) await h.http().get(`/admin/${path}`).expect(401);
  });

  it('lista e filtra conversas de forma centralizada', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect(await lastStatus(phone)).toBe('SENT'));
    const { id } = await h.conversationOf(phone);
    const { body } = await h.adminApi('get', '/conversations?channel=WHATSAPP&mode=AI').expect(200);
    expect(body.find((c: { id: string }) => c.id === id)).toMatchObject({ windowOpen: true });
    expect((await h.adminApi('get', '/conversations?channel=INSTAGRAM').expect(200)).body).toEqual([]);
    expect((await h.adminApi('get', `/conversations/${id}`).expect(200)).body.messages).toHaveLength(2);
    await h.adminApi('get', '/conversations?channel=TELEGRAM').expect(400);
  });

  it('com o canal desligado guarda as mensagens mas não responde', async () => {
    const phone = newPhone();
    await h.adminApi('patch', '/channels/WHATSAPP').send({ enabled: false }).expect(200);
    try {
      await h.receive(waMessage(phone, 'Olá'));
      await settle();
      expect(await h.messagesOf(phone)).toHaveLength(1);
      expect(h.send).not.toHaveBeenCalled();
    } finally {
      await h.adminApi('patch', '/channels/WHATSAPP').send({ enabled: true }).expect(200);
    }
  });

  it('Instagram e Messenger estão desligados e não podem ser ativados', async () => {
    for (const c of ['INSTAGRAM', 'MESSENGER']) await h.adminApi('patch', `/channels/${c}`).send({ enabled: true }).expect(409);
  });

  it('une contactos a pedido', async () => {
    const [a, b] = [newPhone(), newPhone()];
    await h.receive(waMessage(a, 'Olá'), waMessage(b, 'Olá'));
    await until(async () => expect(await h.messagesOf(b)).not.toHaveLength(0));
    const [ia, ib] = await Promise.all(
      [a, b].map((phone) => h.prisma.contactIdentity.findFirstOrThrow({ where: { phone } })),
    );
    const { body } = await h
      .adminApi('post', `/contacts/${ia!.contactId}/merge`)
      .send({ sourceId: ib!.contactId })
      .expect(201);
    expect(body.identities).toHaveLength(2);
  });
});
