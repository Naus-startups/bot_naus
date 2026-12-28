import { Controller, Get, Module } from '@nestjs/common';
import { EnvModule } from './config/env.module.js';
import { InboxController } from './inbox/inbox.controller.js';
import { MessagingModule } from './messaging/messaging.module.js';
import { PrismaModule, PrismaService } from './prisma/prisma.service.js';
import { QueueModule } from './queue/queue.module.js';
import { QueueService } from './queue/queue.service.js';

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
  ) {}

  @Get()
  async check() {
    await Promise.all([this.prisma.$queryRaw`SELECT 1`, this.queue.ping()]);
    return { ok: true };
  }
}

@Module({ imports: [EnvModule, PrismaModule, QueueModule, MessagingModule], controllers: [HealthController, InboxController] })
export class AppModule {}
