import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ChannelsService } from '../channels/channels.service.js';
import type { Channel, ConversationMode, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queue/queue.service.js';

export interface ListFilter {
  channel?: Channel;
  mode?: ConversationMode;
  before?: Date;
}

/** Bloqueia a conversa até ao fim da transação: mensagens, IA e humanos passam um de cada vez. */
export async function lockConversation(tx: Prisma.TransactionClient, id: string) {
  await tx.$queryRaw`SELECT id FROM conversations WHERE id = ${id} FOR UPDATE`;
  return tx.conversation.findUnique({ where: { id }, include: { identity: true } });
}

@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: ChannelsService,
    private readonly queue: QueueService,
  ) {}

  windowOpen(channel: Channel, lastInboundAt: Date | null): boolean {
    return !!lastInboundAt && Date.now() - lastInboundAt.getTime() < this.channels.adapter(channel).replyWindowMs;
  }

  async list({ channel, mode, before }: ListFilter) {
    const rows = await this.prisma.conversation.findMany({
      where: { mode, identity: { channel }, lastMessageAt: before && { lt: before } },
      include: { identity: { include: { contact: true } }, messages: { orderBy: { seq: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 50,
    });
    return rows.map(({ messages, ...c }) => ({
      ...c,
      lastMessage: messages[0] ?? null,
      windowOpen: this.windowOpen(c.identity.channel, c.lastInboundAt),
    }));
  }

  /** As 100 mensagens mais recentes, por ordem; `beforeSeq` vai buscar as anteriores. */
  async get(id: string, beforeSeq?: number) {
    const found = await this.prisma.conversation.findUnique({
      where: { id },
      include: {
        identity: { include: { contact: true } },
        lead: true,
        messages: { where: { seq: beforeSeq && { lt: beforeSeq } }, orderBy: { seq: 'desc' }, take: 100 },
      },
    });
    if (!found) throw new NotFoundException();
    return {
      ...found,
      messages: found.messages.reverse(),
      windowOpen: this.windowOpen(found.identity.channel, found.lastInboundAt),
    };
  }

  /** HUMAN pausa a IA; AI devolve-lhe a conversa. */
  async setMode(id: string, mode: 'HUMAN' | 'AI') {
    const { count } = await this.prisma.conversation.updateMany({
      where: { id },
      data: { mode, ...(mode === 'AI' && { handoffReason: null }) },
    });
    if (!count) throw new NotFoundException();
    return this.prisma.conversation.findUniqueOrThrow({ where: { id } });
  }

  /** O cliente ficou sem a resposta automática: alguém da equipa tem de ver. */
  async flagUndelivered(tx: Prisma.TransactionClient, id: string) {
    await tx.conversation.updateMany({
      where: { id, mode: 'AI' },
      data: { mode: 'WAITING_HUMAN', handoffReason: 'Uma resposta automática pode não ter chegado ao cliente' },
    });
  }

  /** Resposta de um humano. Assume a conversa. Repetir o mesmo clientId não envia outra vez. */
  async sendHuman(id: string, text: string, clientId: string) {
    const message = await this.prisma.$transaction(async (tx) => {
      const conversation = await lockConversation(tx, id);
      if (!conversation) throw new NotFoundException();

      const existing = await tx.message.findUnique({ where: { clientId } });
      if (existing) {
        if (existing.conversationId !== id || existing.text !== text) {
          throw new ConflictException('Este clientId já foi usado noutra mensagem.');
        }
        return existing;
      }

      const { channel } = conversation.identity;
      if (!(await this.channels.settings(channel)).enabled) throw new ConflictException('O canal está desativado.');
      if (text.length > this.channels.adapter(channel).maxTextLength) {
        throw new ConflictException('A mensagem é demasiado longa para este canal.');
      }
      if (!this.windowOpen(channel, conversation.lastInboundAt)) {
        throw new ConflictException('A janela de resposta fechou. É preciso esperar que o cliente volte a escrever.');
      }

      const now = new Date();
      await tx.conversation.update({ where: { id }, data: { mode: 'HUMAN', lastMessageAt: now } });
      return tx.message.create({
        data: {
          conversationId: id,
          channel,
          direction: 'OUTBOUND',
          author: 'HUMAN',
          type: 'text',
          text,
          status: 'PENDING',
          clientId,
          sentAt: now,
        },
      });
    });
    if (message.status === 'PENDING') await this.queue.outbound(message.id);
    return message;
  }
}
