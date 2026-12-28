import { Injectable, Logger } from '@nestjs/common';
import { ChannelSendError } from '../channels/channel.types.js';
import { ChannelsService } from '../channels/channels.service.js';
import { ConversationsService, lockConversation } from '../conversations/conversations.service.js';
import type { MessageStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class OutboundService {
  private readonly logger = new Logger(OutboundService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: ChannelsService,
    private readonly conversations: ConversationsService,
  ) {}

  async process(messageId: string, finalAttempt: boolean) {
    const claimed = await this.claim(messageId);
    if (!claimed) return;
    const { message, to } = claimed;

    let externalId: string;
    try {
      ({ externalId } = await this.channels.adapter(message.channel).sendText(to, message.text ?? ''));
    } catch (error) {
      const kind = error instanceof ChannelSendError ? error.kind : 'unknown';
      const reason = error instanceof ChannelSendError ? error.message : 'Erro inesperado no envio.';
      if (kind === 'retryable' && !finalAttempt) {
        await this.finish(messageId, 'PENDING', reason);
        throw error;
      }
      this.logger.error(`Envio falhado (${kind}): ${reason}`);
      await this.finish(messageId, kind === 'unknown' ? 'UNKNOWN' : 'FAILED', reason);
      return;
    }
    await this.prisma.message.update({
      where: { id: messageId },
      data: { status: 'SENT', externalId, error: null, sentAt: new Date() },
    });
  }

  /** Reserva a mensagem antes de enviar, para que nunca saia duas vezes. */
  private async claim(messageId: string) {
    return this.prisma.$transaction(async (tx) => {
      const { conversationId } = await tx.message.findUniqueOrThrow({ where: { id: messageId } });
      const conversation = await lockConversation(tx, conversationId);
      const message = await tx.message.findUniqueOrThrow({ where: { id: messageId } });
      if (!conversation) return null;

      const close = async (status: MessageStatus, error: string) => {
        await tx.message.update({ where: { id: messageId }, data: { status, error } });
        if (status !== 'CANCELLED') await this.conversations.flagUndelivered(tx, conversationId);
        return null;
      };
      // Uma tentativa anterior parou a meio do envio: pode ter saído.
      if (message.status === 'SENDING') return close('UNKNOWN', 'Interrompida durante o envio.');
      if (message.status !== 'PENDING') return null;
      if (message.author === 'AI' && conversation.mode === 'HUMAN') {
        return close('CANCELLED', 'Um humano assumiu a conversa.');
      }
      if (!(await this.channels.settings(message.channel)).enabled) return close('FAILED', 'Canal desativado.');
      if (!this.conversations.windowOpen(message.channel, conversation.lastInboundAt)) {
        return close('FAILED', 'Janela de resposta fechada.');
      }
      await tx.message.update({ where: { id: messageId }, data: { status: 'SENDING' } });
      return { message, to: { userId: conversation.identity.userId, phone: conversation.identity.phone } };
    });
  }

  private async finish(id: string, status: MessageStatus, error: string) {
    await this.prisma.$transaction(async (tx) => {
      const { conversationId } = await tx.message.update({ where: { id }, data: { status, error } });
      if (status !== 'PENDING') await this.conversations.flagUndelivered(tx, conversationId);
    });
  }
}
