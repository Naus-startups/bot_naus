import { ConflictException, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Channel } from '../generated/prisma/client.js';
import { InstagramAdapter } from '../instagram/instagram.adapter.js';
import { MessengerAdapter } from '../messenger/messenger.adapter.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WhatsAppAdapter } from '../whatsapp/whatsapp.adapter.js';
import type { ChannelAdapter } from './channel.types.js';

@Injectable()
export class ChannelsService implements OnModuleInit {
  private readonly adapters: Record<Channel, ChannelAdapter>;

  constructor(
    private readonly prisma: PrismaService,
    whatsapp: WhatsAppAdapter,
    instagram: InstagramAdapter,
    messenger: MessengerAdapter,
  ) {
    this.adapters = { WHATSAPP: whatsapp, INSTAGRAM: instagram, MESSENGER: messenger };
  }

  async onModuleInit() {
    for (const { channel, available } of Object.values(this.adapters)) {
      await this.prisma.channelSetting.upsert({
        where: { channel },
        create: { channel, enabled: available, autoReply: available },
        update: {},
      });
    }
  }

  adapter(channel: Channel): ChannelAdapter {
    return this.adapters[channel];
  }

  async settings(channel: Channel) {
    const s = await this.prisma.channelSetting.findUniqueOrThrow({ where: { channel } });
    const enabled = s.enabled && this.adapters[channel].available;
    return { enabled, autoReply: enabled && s.autoReply };
  }

  async list() {
    const rows = await this.prisma.channelSetting.findMany({ orderBy: { channel: 'asc' } });
    return rows.map((r) => ({ ...r, available: this.adapters[r.channel].available }));
  }

  async update(channel: Channel, data: { enabled?: boolean; autoReply?: boolean }) {
    if (data.enabled && !this.adapters[channel].available) {
      throw new ConflictException(`${channel} ainda não está integrado, não pode ser ativado.`);
    }
    return this.prisma.channelSetting.update({ where: { channel }, data });
  }
}
