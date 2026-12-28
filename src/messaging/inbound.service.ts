import { Injectable, Logger } from '@nestjs/common';
import type { DeliveryStatus, InboundEvent, InboundMessage } from '../channels/channel.types.js';
import { ContactsService } from '../contacts/contacts.service.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import type { MessageStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queue/queue.service.js';

/** Tipos que ficam no histórico mas não pedem resposta. */
export const SILENT_TYPES = ['reaction', 'system', 'unsupported', 'unknown'];

/** Os estados só avançam; um aviso atrasado não faz recuar. */
const ALLOWED_FROM: Record<DeliveryStatus['status'], MessageStatus[]> = {
  SENT: ['SENDING', 'UNKNOWN'],
  DELIVERED: ['SENDING', 'UNKNOWN', 'SENT'],
  READ: ['SENDING', 'UNKNOWN', 'SENT', 'DELIVERED'],
  FAILED: ['SENDING', 'UNKNOWN', 'SENT'],
};

@Injectable()
export class InboundService {
  private readonly logger = new Logger(InboundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: ContactsService,
    private readonly queue: QueueService,
    private readonly conversations: ConversationsService,
  ) {}

  async process(event: InboundEvent, finalAttempt: boolean) {
    if (event.kind === 'status') return this.applyStatus(event, finalAttempt);
    const messageId = await this.store(event);
    // Também em repetições: se a primeira tentativa parou aqui, a resposta não se perde.
    if (!SILENT_TYPES.includes(event.type)) await this.queue.reply(messageId);
  }

  private async store(event: InboundMessage): Promise<string> {
    const { channel, externalId } = event;
    const existing = await this.prisma.message.findUnique({
      where: { channel_externalId: { channel, externalId } },
    });
    if (existing) return existing.id;

    const sentAt = new Date(event.sentAt);
    return this.prisma.$transaction(async (tx) => {
      const identity = await this.contacts.resolveIdentity(tx, event);
      const conversation = await tx.conversation.upsert({
        where: { identityId: identity.id },
        create: { identityId: identity.id, lastInboundAt: sentAt },
        update: { lastMessageAt: new Date() },
      });
      await tx.conversation.updateMany({
        where: { id: conversation.id, OR: [{ lastInboundAt: null }, { lastInboundAt: { lt: sentAt } }] },
        data: { lastInboundAt: sentAt },
      });
      const message = await tx.message.create({
        data: {
          conversationId: conversation.id,
          channel,
          externalId,
          direction: 'INBOUND',
          author: 'CUSTOMER',
          type: event.type,
          text: event.text,
          status: 'RECEIVED',
          sentAt,
        },
      });
      return message.id;
    });
  }

  private async applyStatus({ channel, externalId, status, errorCodes }: DeliveryStatus, finalAttempt: boolean) {
    const { count } = await this.prisma.message.updateMany({
      where: { channel, externalId, status: { in: ALLOWED_FROM[status] } },
      data: { status, ...(status === 'FAILED' && { error: `Códigos: ${errorCodes.join(', ') || '?'}` }) },
    });
    if (status === 'FAILED') {
      this.logger.warn(`Entrega falhada (códigos: ${errorCodes.join(', ') || '?'})`);
      const failed = count
        ? await this.prisma.message.findUnique({ where: { channel_externalId: { channel, externalId } } })
        : null;
      if (failed) await this.conversations.flagUndelivered(this.prisma, failed.conversationId);
    }
    if (count || (await this.prisma.message.count({ where: { channel, externalId } }))) return;
    // O aviso pode chegar antes de guardarmos o ID do envio: tenta-se mais tarde.
    if (!finalAttempt) throw new Error('Estado de uma mensagem ainda desconhecida.');
    this.logger.warn('Estado ignorado: a mensagem não foi enviada por este sistema.');
  }
}
