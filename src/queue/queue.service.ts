import { createHash } from 'node:crypto';
import { InjectQueue } from '@nestjs/bullmq';
import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Queue } from 'bullmq';
import type { InboundEvent } from '../channels/channel.types.js';
import { ENV, type Env } from '../config/env.js';

export const INBOUND = 'inbound';
export const REPLY = 'reply';
export const OUTBOUND = 'outbound';

const ENQUEUE_TIMEOUT_MS = 5000;

/**
 * O ID de cada trabalho deriva do evento, por isso repetições são ignoradas pela fila.
 * A garantia final contra duplicados são as chaves únicas da base de dados.
 */
@Injectable()
export class QueueService {
  constructor(
    @InjectQueue(INBOUND) private readonly inboundQueue: Queue,
    @InjectQueue(REPLY) private readonly replyQueue: Queue,
    @InjectQueue(OUTBOUND) private readonly outboundQueue: Queue,
    @Inject(ENV) private readonly env: Env,
  ) {}

  inbound(event: InboundEvent) {
    const key = [event.channel, event.kind, event.externalId, event.kind === 'status' ? event.status : ''].join('|');
    return this.add(this.inboundQueue, createHash('sha256').update(key).digest('hex'), event);
  }

  reply(messageId: string) {
    return this.add(this.replyQueue, messageId, { messageId }, this.env.REPLY_DELAY_MS);
  }

  outbound(messageId: string) {
    return this.add(this.outboundQueue, messageId, { messageId });
  }

  async ping() {
    await withTimeout(this.inboundQueue.getJobCounts('waiting'));
  }

  private async add(queue: Queue, jobId: string, data: object, delay = 0) {
    await withTimeout(
      (async () => {
        // Um trabalho falhado com o mesmo ID bloquearia a nova tentativa.
        const previous = await queue.getJob(jobId);
        if (previous && (await previous.isFailed())) return previous.retry('failed');
        await queue.add(queue.name, data, { jobId, delay });
      })(),
    );
  }
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ServiceUnavailableException('Fila indisponível.')), ENQUEUE_TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
