import {
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../common/admin.guard.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { LeadStatus, type Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class LeadsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Um lead por conversa; o estado definido pela equipa nunca é alterado pela IA. */
  async record(
    tx: Prisma.TransactionClient,
    ref: { conversationId: string; contactId: string },
    lead: { interest: string; summary: string },
  ) {
    const data = { interest: lead.interest.slice(0, 200), summary: lead.summary.slice(0, 2000) };
    await tx.lead.upsert({
      where: { conversationId: ref.conversationId },
      create: { ...ref, ...data },
      update: data,
    });
  }

  list() {
    return this.prisma.lead.findMany({ include: { contact: true }, orderBy: { updatedAt: 'desc' }, take: 200 });
  }

  async setStatus(id: string, status: LeadStatus) {
    const { count } = await this.prisma.lead.updateMany({ where: { id }, data: { status } });
    if (!count) throw new NotFoundException();
    return this.prisma.lead.findUniqueOrThrow({ where: { id } });
  }
}

const Update = z.strictObject({ status: z.enum(LeadStatus) });

@Controller('admin/leads')
@UseGuards(AdminGuard)
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list() {
    return this.leads.list();
  }

  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Update)) body: z.infer<typeof Update>) {
    return this.leads.setStatus(id, body.status);
  }
}

@Module({ controllers: [LeadsController], providers: [LeadsService], exports: [LeadsService] })
export class LeadsModule {}
