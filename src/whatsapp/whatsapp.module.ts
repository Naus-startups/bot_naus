import { Module } from '@nestjs/common';
import { QueueModule } from '../queue/queue.module.js';
import { WhatsAppAdapter } from './whatsapp.adapter.js';
import { WhatsAppController } from './whatsapp.controller.js';

@Module({
  imports: [QueueModule],
  controllers: [WhatsAppController],
  providers: [WhatsAppAdapter],
  exports: [WhatsAppAdapter],
})
export class WhatsAppModule {}
