import { Module } from '@nestjs/common';
import { InstagramModule } from '../instagram/instagram.adapter.js';
import { MessengerModule } from '../messenger/messenger.adapter.js';
import { WhatsAppModule } from '../whatsapp/whatsapp.module.js';
import { ChannelsController } from './channels.controller.js';
import { ChannelsService } from './channels.service.js';

@Module({
  imports: [WhatsAppModule, InstagramModule, MessengerModule],
  controllers: [ChannelsController],
  providers: [ChannelsService],
  exports: [ChannelsService],
})
export class ChannelsModule {}
