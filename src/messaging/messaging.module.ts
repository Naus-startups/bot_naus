import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, Module } from '@nestjs/common';
import type { Job } from 'bullmq';
import { AiModule } from '../ai/ai.module.js';
import type { InboundEvent } from '../channels/channel.types.js';
import { ChannelsModule } from '../channels/channels.module.js';
import { ContactsModule } from '../contacts/contacts.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { LeadsModule } from '../leads/leads.module.js';
import { QueueModule } from '../queue/queue.module.js';
import { INBOUND, OUTBOUND, REPLY } from '../queue/queue.service.js';
import { InboundService } from './inbound.service.js';
import { OutboundService } from './outbound.service.js';
import { ReplyService } from './reply.service.js';

const isFinal = (job: Job) => job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

abstract class BaseProcessor extends WorkerHost {
  protected readonly logger = new Logger(this.constructor.name);

  @OnWorkerEvent('failed')
  onFailed(job: Job | undefined, error: Error) {
    // Só o tipo de erro: a mensagem pode conter dados do cliente.
    this.logger.warn(`Tentativa ${job?.attemptsMade} falhou: ${error.name}`);
  }

  @OnWorkerEvent('error')
  onError(error: Error) {
    this.logger.error(`Erro na fila: ${error.name}`);
  }
}

// Um de cada vez, para respeitar a ordem de chegada.
@Processor(INBOUND, { concurrency: 1 })
export class InboundProcessor extends BaseProcessor {
  constructor(private readonly service: InboundService) {
    super();
  }
  process(job: Job<InboundEvent>) {
    return this.service.process(job.data, isFinal(job));
  }
}

@Processor(REPLY, { concurrency: 5 })
export class ReplyProcessor extends BaseProcessor {
  constructor(private readonly service: ReplyService) {
    super();
  }
  process(job: Job<{ messageId: string }>) {
    return this.service.process(job.data.messageId, isFinal(job));
  }
}

@Processor(OUTBOUND, { concurrency: 5 })
export class OutboundProcessor extends BaseProcessor {
  constructor(private readonly service: OutboundService) {
    super();
  }
  process(job: Job<{ messageId: string }>) {
    return this.service.process(job.data.messageId, isFinal(job));
  }
}

@Module({
  imports: [QueueModule, ChannelsModule, ConversationsModule, ContactsModule, LeadsModule, AiModule],
  providers: [InboundService, ReplyService, OutboundService, InboundProcessor, ReplyProcessor, OutboundProcessor],
})
export class MessagingModule {}
