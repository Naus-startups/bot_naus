import {
  Body,
  Controller,
  Get,
  HttpCode,
  Module,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { ChannelsModule } from '../channels/channels.module.js';
import { AdminGuard } from '../common/admin.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { Channel, ConversationMode } from '../generated/prisma/client.js';
import { QueueModule } from '../queue/queue.module.js';
import { ConversationsService } from './conversations.service.js';

const ListQuery = z.object({
  channel: z.enum(Channel).optional(),
  mode: z.enum(ConversationMode).optional(),
  before: z.coerce.date().optional(),
});
const GetQuery = z.object({ beforeSeq: z.coerce.number().int().positive().optional() });
const Send = z.strictObject({ text: z.string().trim().min(1), clientId: z.uuid() });

/** API da caixa de entrada centralizada. */
@Controller('admin/conversations')
@UseGuards(AdminGuard)
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(@Query(new ZodPipe(ListQuery)) query: z.infer<typeof ListQuery>) {
    return this.conversations.list(query);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(GetQuery)) query: z.infer<typeof GetQuery>) {
    return this.conversations.get(id, query.beforeSeq);
  }

  @Post(':id/messages')
  @HttpCode(202)
  send(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Send)) body: z.infer<typeof Send>) {
    return this.conversations.sendHuman(id, body.text, body.clientId);
  }

  @Post(':id/takeover')
  @HttpCode(200)
  takeover(@Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.setMode(id, 'HUMAN');
  }

  @Post(':id/release')
  @HttpCode(200)
  release(@Param('id', ParseUUIDPipe) id: string) {
    return this.conversations.setMode(id, 'AI');
  }
}

@Module({
  imports: [ChannelsModule, QueueModule],
  controllers: [ConversationsController],
  providers: [ConversationsService],
  exports: [ConversationsService],
})
export class ConversationsModule {}
