import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import { INBOUND, OUTBOUND, QueueService, REPLY } from './queue.service.js';

@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ENV],
      useFactory: (env: Env) => ({
        connection: { url: env.REDIS_URL },
        prefix: env.QUEUE_PREFIX,
        defaultJobOptions: {
          attempts: 6,
          backoff: { type: 'exponential', delay: env.QUEUE_BACKOFF_MS },
          // Os trabalhos contêm mensagens de clientes: não ficam no Redis mais do que o necessário.
          removeOnComplete: { age: 24 * 3600 },
          removeOnFail: { age: 7 * 24 * 3600 },
        },
      }),
    }),
    BullModule.registerQueue({ name: INBOUND }, { name: REPLY }, { name: OUTBOUND }),
  ],
  providers: [QueueService],
  exports: [QueueService],
})
export class QueueModule {}
