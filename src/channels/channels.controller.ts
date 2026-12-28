import { Body, Controller, Get, Param, ParseEnumPipe, Patch, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../common/admin.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { Channel } from '../generated/prisma/client.js';
import { ChannelsService } from './channels.service.js';

const Update = z.strictObject({ enabled: z.boolean().optional(), autoReply: z.boolean().optional() });

@Controller('admin/channels')
@UseGuards(AdminGuard)
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

  @Get()
  list() {
    return this.channels.list();
  }

  @Patch(':channel')
  update(
    @Param('channel', new ParseEnumPipe(Channel)) channel: Channel,
    @Body(new ZodPipe(Update)) body: z.infer<typeof Update>,
  ) {
    return this.channels.update(channel, body);
  }
}
