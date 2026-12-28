import { Body, Controller, Delete, HttpCode, Module, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../common/admin.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { ContactsService } from './contacts.service.js';

const Merge = z.strictObject({ sourceId: z.uuid() });

@Controller('admin/contacts')
@UseGuards(AdminGuard)
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Post(':id/merge')
  merge(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Merge)) body: z.infer<typeof Merge>) {
    return this.contacts.merge(id, body.sourceId);
  }

  @Delete(':id')
  @HttpCode(204)
  erase(@Param('id', ParseUUIDPipe) id: string) {
    return this.contacts.erase(id);
  }
}

@Module({ controllers: [ContactsController], providers: [ContactsService], exports: [ContactsService] })
export class ContactsModule {}
