import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { InboundMessage } from '../channels/channel.types.js';
import type { ContactIdentity, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Encontra ou cria a identidade de quem escreveu. Só junta com base em identificadores
   * dados pela plataforma, nunca pelo nome.
   */
  async resolveIdentity(
    tx: Prisma.TransactionClient,
    { channel, sender }: Pick<InboundMessage, 'channel' | 'sender'>,
  ): Promise<ContactIdentity> {
    const { userId, phone, username, name } = sender;
    const byUserId = userId
      ? await tx.contactIdentity.findUnique({ where: { channel_userId: { channel, userId } } })
      : null;
    const byPhone = phone
      ? await tx.contactIdentity.findUnique({ where: { channel_phone: { channel, phone } } })
      : null;

    let match = byUserId;
    if (!match && byPhone && (!userId || !byPhone.userId)) match = byPhone;

    // O número pertence agora a outra pessoa: deixa de identificar a anterior.
    if (byPhone && byPhone.id !== match?.id) {
      await tx.contactIdentity.update({ where: { id: byPhone.id }, data: { phone: null } });
    }

    if (match) {
      if (name) await tx.contact.updateMany({ where: { id: match.contactId, name: null }, data: { name } });
      return tx.contactIdentity.update({
        where: { id: match.id },
        data: { userId: userId ?? undefined, phone: phone ?? undefined, username: username ?? undefined },
      });
    }
    return tx.contactIdentity.create({
      data: { channel, userId, phone, username, contact: { create: { name } } },
    });
  }

  /** Pedido de eliminação de dados: apaga o contacto e todo o seu histórico. Irreversível. */
  async erase(id: string) {
    await this.prisma.$transaction(async (tx) => {
      const conversations = await tx.conversation.findMany({ where: { identity: { contactId: id } }, select: { id: true } });
      const conversationId = { in: conversations.map((c) => c.id) };
      await tx.aiCall.deleteMany({ where: { conversationId } });
      await tx.lead.deleteMany({ where: { OR: [{ contactId: id }, { conversationId }] } });
      await tx.message.deleteMany({ where: { conversationId } });
      await tx.conversation.deleteMany({ where: { id: conversationId } });
      await tx.contactIdentity.deleteMany({ where: { contactId: id } });
      const { count } = await tx.contact.deleteMany({ where: { id } });
      if (!count) throw new NotFoundException('Contacto não encontrado.');
    });
  }

  /** União feita por um humano: tudo o que é de `sourceId` passa para `targetId`. */
  async merge(targetId: string, sourceId: string) {
    if (targetId === sourceId) throw new BadRequestException('São o mesmo contacto.');
    return this.prisma.$transaction(async (tx) => {
      if ((await tx.contact.count({ where: { id: { in: [targetId, sourceId] } } })) !== 2) {
        throw new NotFoundException('Contacto não encontrado.');
      }
      await tx.contactIdentity.updateMany({ where: { contactId: sourceId }, data: { contactId: targetId } });
      await tx.lead.updateMany({ where: { contactId: sourceId }, data: { contactId: targetId } });
      await tx.contact.delete({ where: { id: sourceId } });
      return tx.contact.findUniqueOrThrow({ where: { id: targetId }, include: { identities: true } });
    });
  }
}
