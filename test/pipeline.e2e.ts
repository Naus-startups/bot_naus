import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Harness, aiReply, newPhone, settle, startHarness, until, waMessage } from './harness.ts';

let h: Harness;
beforeAll(async () => {
  h = await startHarness('pipeline');
});
afterAll(() => h?.close());
beforeEach(() => h.reset());

describe('webhook', () => {
  it('confirma a verificação só com o token certo', async () => {
    const q = (token: string) => `/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`;
    await h.http().get(q('verificacao-de-teste')).expect(200, '42');
    await h.http().get(q('errado')).expect(403);
  });

  it('recusa assinaturas inválidas', async () => {
    const phone = newPhone();
    await h.post({ messages: [waMessage(phone, 'Olá')] }, 'sha256=00').expect(401);
    await settle();
    expect(await h.messagesOf(phone)).toHaveLength(0);
  });

  it('aceita corpos acima do limite normal de 100 KB', async () => {
    await h.post({ padding: 'x'.repeat(300_000) }).expect(200);
  });
});

describe('fluxo de mensagens', () => {
  it('recebe, responde e regista a entrega', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Olá'));
    await until(async () => expect((await h.messagesOf(phone)).at(-1)?.status).toBe('SENT'));
    const [inbound, outbound] = await h.messagesOf(phone);
    expect(inbound).toMatchObject({ direction: 'INBOUND', text: 'Olá', channel: 'WHATSAPP' });
    expect(outbound).toMatchObject({ author: 'AI', text: 'Resposta da IA', replyToId: inbound!.id });
    expect(h.send).toHaveBeenCalledExactlyOnceWith({ phone, userId: null }, 'Resposta da IA');

    await h.status(outbound!.externalId!, 'read');
    await until(async () => expect((await h.messagesOf(phone)).at(-1)?.status).toBe('READ'));
    await h.status(outbound!.externalId!, 'delivered');
    await settle();
    expect((await h.messagesOf(phone)).at(-1)?.status).toBe('READ');
  });

  it('o mesmo evento repetido, em paralelo e mais tarde, gera uma só resposta', async () => {
    const phone = newPhone();
    const m = waMessage(phone, 'Olá');
    await Promise.all([h.receive(m), h.receive(m), h.receive(m)]);
    await until(() => expect(h.send).toHaveBeenCalledTimes(1));
    await h.receive(m);
    await settle();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(await h.messagesOf(phone)).toHaveLength(2);
  });

  it('a base de dados evita duplicados mesmo que a fila repita os trabalhos', async () => {
    const phone = newPhone();
    const m = waMessage(phone, 'Olá');
    await h.receive(m);
    await until(async () => expect((await h.messagesOf(phone)).at(-1)?.status).toBe('SENT'));
    const { InboundService } = await import('../src/messaging/inbound.service.js');
    const { ReplyService } = await import('../src/messaging/reply.service.js');
    const { OutboundService } = await import('../src/messaging/outbound.service.js');
    const [inbound, outbound] = await h.messagesOf(phone);
    await h.get(InboundService).process(
      {
        kind: 'message',
        channel: 'WHATSAPP',
        externalId: m.id,
        sender: { userId: null, phone, username: null, name: null },
        type: 'text',
        text: 'Olá',
        sentAt: new Date().toISOString(),
      },
      false,
    );
    await h.get(ReplyService).process(inbound!.id, false);
    await h.get(OutboundService).process(outbound!.id, false);
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(await h.messagesOf(phone)).toHaveLength(2);
  });

  it('mensagens seguidas recebem uma resposta, com todas no contexto', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Olá'), waMessage(phone, 'Quero um site'), waMessage(phone, 'Fazem?'));
    await until(() => expect(h.send).toHaveBeenCalledTimes(1));
    await settle();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.generate.mock.calls[0]![0].history.map((t) => t.text)).toEqual(['Olá', 'Quero um site', 'Fazem?']);
  });

  it('mantém o contexto entre mensagens', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Primeira'));
    await until(async () => expect((await h.messagesOf(phone)).at(-1)?.status).toBe('SENT'));
    await h.receive(waMessage(phone, 'Segunda'));
    await until(() => expect(h.generate).toHaveBeenCalledTimes(2));
    expect(h.generate.mock.calls[1]![0].history).toEqual([
      { role: 'customer', text: 'Primeira' },
      { role: 'business', text: 'Resposta da IA' },
      { role: 'customer', text: 'Segunda' },
    ]);
    await until(() => expect(h.sentTo(phone)).toHaveLength(2));
  });

  it('descarta a resposta se chegar outra mensagem enquanto a IA pensa', async () => {
    const phone = newPhone();
    let release!: () => void;
    h.generate.mockImplementationOnce(async () => {
      await new Promise<void>((r) => (release = r));
      return aiReply({ reply: 'desatualizada' });
    });
    await h.receive(waMessage(phone, 'Um'));
    await until(() => expect(h.generate).toHaveBeenCalledTimes(1));
    await h.receive(waMessage(phone, 'Dois'));
    await until(async () => expect(await h.messagesOf(phone)).not.toHaveLength(1));
    release();
    await until(() => expect(h.sentTo(phone)).not.toHaveLength(0));
    await settle();
    expect(h.sentTo(phone)).toEqual(['Resposta da IA']);
  });

  it('não responde a reações nem a mensagens fora da janela de 24 horas', async () => {
    const phone = newPhone();
    const old = String(Math.floor(Date.now() / 1000) - 25 * 3600);
    await h.receive(waMessage(phone, '', { type: 'reaction', text: undefined }));
    await h.receive(waMessage(newPhone(), 'Antiga', { timestamp: old }));
    await settle();
    expect(h.generate).not.toHaveBeenCalled();
  });
});

describe('contactos', () => {
  it('atende clientes sem número visível e junta-os quando o número aparece', async () => {
    const phone = newPhone();
    const userId = `AO.${phone}`;
    await h.receive(waMessage('', 'Olá', { from: undefined, from_user_id: userId }));
    await until(() => expect(h.send).toHaveBeenCalledWith({ phone: null, userId }, 'Resposta da IA'));
    await h.receive(waMessage(phone, 'De novo', { from_user_id: userId }));
    await h.receive(waMessage(phone, 'Só número'));
    await until(async () => expect((await h.messagesOf(phone)).filter((m) => m.direction === 'INBOUND')).toHaveLength(3));
    expect(await h.prisma.contactIdentity.count({ where: { OR: [{ phone }, { userId }] } })).toBe(1);
  });

  it('não junta pessoas diferentes quando um número muda de dono', async () => {
    const phone = newPhone();
    await h.receive(waMessage(phone, 'Antigo dono', { from_user_id: `A.${phone}` }));
    await h.receive(waMessage(phone, 'Novo dono', { from_user_id: `B.${phone}` }));
    await until(async () => {
      const rows = await h.prisma.contactIdentity.findMany({
        where: { userId: { in: [`A.${phone}`, `B.${phone}`] } },
        orderBy: { userId: 'asc' },
      });
      expect(rows.map((r) => r.phone)).toEqual([null, phone]);
      expect(rows[0]!.contactId).not.toBe(rows[1]!.contactId);
    });
  });
});
