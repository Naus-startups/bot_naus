import type { Channel } from '../generated/prisma/client.js';

/** Formato comum das mensagens recebidas. Datas em ISO, porque passam pela fila. */
export interface InboundMessage {
  kind: 'message';
  channel: Channel;
  externalId: string;
  /** Pelo menos um dos dois vem sempre preenchido. */
  sender: { userId: string | null; phone: string | null; username: string | null; name: string | null };
  type: string;
  text: string | null;
  sentAt: string;
}

export interface DeliveryStatus {
  kind: 'status';
  channel: Channel;
  externalId: string;
  status: 'SENT' | 'DELIVERED' | 'READ' | 'FAILED';
  errorCodes: string[];
}

export type InboundEvent = InboundMessage | DeliveryStatus;

export interface Recipient {
  userId: string | null;
  phone: string | null;
}

/** Contrato que cada plataforma implementa. O resto do sistema só conhece isto. */
export interface ChannelAdapter {
  readonly channel: Channel;
  /** false = integração por implementar; o canal não pode ser ativado. */
  readonly available: boolean;
  readonly maxTextLength: number;
  /** Tempo após a última mensagem do cliente em que se pode responder livremente. */
  readonly replyWindowMs: number;
  /** Indicação de formatação dada à IA. */
  readonly formatHint: string;
  /** true se a mensagem veio do nosso simulador e não de um cliente real. */
  isSimulated(externalId: string): boolean;
  sendText(to: Recipient, text: string): Promise<{ externalId: string }>;
}

/**
 * rejected: a plataforma recusou, repetir não resolve.
 * retryable: garantidamente não saiu, pode repetir-se.
 * unknown: não se sabe se saiu, não se repete para não duplicar.
 */
export class ChannelSendError extends Error {
  constructor(
    readonly kind: 'rejected' | 'retryable' | 'unknown',
    message: string,
  ) {
    super(message);
  }
}

export const DAY_MS = 24 * 60 * 60_000;
