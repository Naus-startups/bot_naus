import { Injectable } from '@nestjs/common';
import { AiService } from '../ai/ai.service.js';
import { AiError, type AiReply, type AiTurn } from '../ai/ai.types.js';
import { buildInstructions } from '../ai/knowledge.js';
import { asksForHuman, humanRequested, programmedReply } from '../ai/programmed.js';
import { ChannelsService } from '../channels/channels.service.js';
import { ConversationsService, lockConversation } from '../conversations/conversations.service.js';
import type { Message, Prisma } from '../generated/prisma/client.js';
import { LeadsService } from '../leads/leads.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueService } from '../queue/queue.service.js';
import { SILENT_TYPES } from './inbound.service.js';

/** Contexto suficiente para atendimento, sem gastar tokens a mais. */
const HISTORY_LIMIT = 12;

interface Generated {
  reply: AiReply;
  source: string;
}
@Injectable()
export class ReplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly channels: ChannelsService,
    private readonly conversations: ConversationsService,
    private readonly leads: LeadsService,
    private readonly queue: QueueService,
    private readonly ai: AiService,
  ) {}

  async process(messageId: string, finalAttempt: boolean) {
    const trigger = await this.prisma.message.findUniqueOrThrow({
      where: { id: messageId },
      include: { conversation: true },
    });

    const previous = await this.prisma.message.findUnique({ where: { replyToId: messageId } });
    if (previous) {
      if (previous.status === 'PENDING') await this.queue.outbound(previous.id);
      return;
    }

    const { conversation, channel } = trigger;
    if (conversation.mode !== 'AI') return;
    if (!(await this.channels.settings(channel)).autoReply) return;
    if (!this.conversations.windowOpen(channel, conversation.lastInboundAt)) return;
    // Mensagens seguidas: só a última gera resposta, com todas no histórico.
    if (!(await this.isLatest(this.prisma, trigger))) return;

    const reply = await this.generate(trigger, finalAttempt);
    const outboundId = await this.save(trigger, reply);
    if (outboundId) await this.queue.outbound(outboundId);
  }

  private async generate(trigger: Message, finalAttempt: boolean): Promise<Generated> {
    const rows = await this.history(trigger);
    const pending = rows
      .slice(rows.findLastIndex((m) => m.direction === 'OUTBOUND') + 1)
      .flatMap((m) => m.text ?? []);
    if (pending.some(asksForHuman)) return { reply: humanRequested(), source: 'programmed' };
    const adapter = this.channels.adapter(trigger.channel);
    try {
      const reply = await this.ai.generate(
        { instructions: buildInstructions(adapter.formatHint), history: toTurns(rows) },
        {
          conversationId: trigger.conversationId,
          simulated: rows.every((m) => m.direction === 'OUTBOUND' || adapter.isSimulated(m.externalId ?? '')),
        },
      );
      return { reply, source: 'ai' };
    } catch (error) {
      const retryable = !(error instanceof AiError) || error.retryable;
      if (retryable && !finalAttempt) throw error;
      this.ai.logFallback(error);
      const previous = rows.findLast((m) => m.direction === 'OUTBOUND')?.text ?? null;
      return { reply: programmedReply(pending, previous), source: 'programmed' };
    }
  }

  private async history(trigger: Message): Promise<Message[]> {
    const rows = await this.prisma.message.findMany({
      where: {
        conversationId: trigger.conversationId,
        seq: { lte: trigger.seq },
        type: { notIn: SILENT_TYPES },
        // O que o cliente não recebeu não conta como dito.
        status: { notIn: ['FAILED', 'CANCELLED'] },
      },
      orderBy: { seq: 'desc' },
      take: HISTORY_LIMIT,
    });
    rows.reverse();
    return rows.slice(rows.findIndex((m) => m.direction === 'INBOUND'));
  }

  /** Volta a confirmar tudo com a conversa bloqueada: a IA pode ter demorado e a situação mudado. */
  private async save(trigger: Message, { reply, source }: Generated): Promise<string | null> {
    return this.prisma.$transaction(async (tx) => {
      const conversation = await lockConversation(tx, trigger.conversationId);
      if (conversation?.mode !== 'AI' || !(await this.isLatest(tx, trigger))) return null;

      const now = new Date();
      await tx.conversation.update({
        where: { id: conversation.id },
        data: {
          lastMessageAt: now,
          ...(reply.handoff && { mode: 'WAITING_HUMAN', handoffReason: reply.handoffReason?.slice(0, 500) ?? null }),
        },
      });
      if (reply.lead) {
        const ref = { conversationId: conversation.id, contactId: conversation.identity.contactId };
        await this.leads.record(tx, ref, reply.lead);
      }
      const message = await tx.message.create({
        data: {
          conversationId: conversation.id,
          channel: trigger.channel,
          direction: 'OUTBOUND',
          author: 'AI',
          type: 'text',
          text: reply.reply.trim().slice(0, this.channels.adapter(trigger.channel).maxTextLength),
          status: 'PENDING',
          source,
          replyToId: trigger.id,
          sentAt: now,
        },
      });
      return message.id;
    });
  }

  private async isLatest(db: Prisma.TransactionClient, { conversationId, seq }: Message): Promise<boolean> {
    const newer = await db.message.count({
      where: { conversationId, direction: 'INBOUND', seq: { gt: seq }, type: { notIn: SILENT_TYPES } },
    });
    return newer === 0;
  }
}

function toTurns(rows: Message[]): AiTurn[] {
  return rows.map((m) => ({
    role: m.direction === 'INBOUND' ? 'customer' : 'business',
    text:
      m.direction === 'INBOUND' && m.type !== 'text'
        ? `[O cliente enviou conteúdo do tipo "${m.type}", que não podes abrir]${m.text ? ` ${m.text}` : ''}`
        : (m.text ?? '[mensagem vazia]'),
  }));
}
