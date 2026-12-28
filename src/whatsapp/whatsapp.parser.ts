import type { DeliveryStatus, InboundEvent } from '../channels/channel.types.js';

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

const MAX_TEXT = 4096;
const STATUSES: Record<string, DeliveryStatus['status']> = {
  sent: 'SENT',
  delivered: 'DELIVERED',
  read: 'READ',
  failed: 'FAILED',
};

export function isWhatsAppPayload(body: unknown): boolean {
  const b = obj(body);
  return b.object === 'whatsapp_business_account' && Array.isArray(b.entry);
}

/** Traduz um webhook da Cloud API para o formato comum. Ignora o que não reconhece. */
export function parseWhatsAppPayload(body: unknown, phoneNumberId: string, now = new Date()): InboundEvent[] {
  const events: InboundEvent[] = [];
  for (const entry of list(obj(body).entry)) {
    for (const change of list(entry.changes)) {
      const value = obj(change.value);
      if (change.field !== 'messages' || obj(value.metadata).phone_number_id !== phoneNumberId) continue;

      const contacts = list(value.contacts);
      for (const m of list(value.messages)) {
        const externalId = str(m.id);
        // O número pode faltar quando o cliente usa um nome de utilizador; nesse caso vem só o user_id.
        const phone = str(m.from);
        const userId = str(m.from_user_id);
        // As conversas de grupo não fazem parte do atendimento.
        if (!externalId || (!phone && !userId) || m.group_id) continue;

        const contact = contacts.find(
          (c) => (userId && c.user_id === userId) || (phone && c.wa_id === phone),
        );
        const profile = obj(contact?.profile);
        const type = str(m.type) ?? 'unknown';
        events.push({
          kind: 'message',
          channel: 'WHATSAPP',
          externalId,
          sender: {
            userId,
            phone,
            username: str(profile.username),
            name: str(profile.name)?.slice(0, 200) ?? null,
          },
          type,
          text: extractText(type, m)?.slice(0, MAX_TEXT) ?? null,
          sentAt: parseTimestamp(m.timestamp, now).toISOString(),
        });
      }

      for (const s of list(value.statuses)) {
        const externalId = str(s.id);
        const status = STATUSES[str(s.status) ?? ''];
        if (!externalId || !status) continue;
        events.push({
          kind: 'status',
          channel: 'WHATSAPP',
          externalId,
          status,
          errorCodes: list(s.errors).map((e) => String(e.code)),
        });
      }
    }
  }
  return events;
}

function extractText(type: string, m: Obj): string | null {
  switch (type) {
    case 'text':
      return str(obj(m.text).body);
    case 'image':
    case 'video':
    case 'document':
      return str(obj(m[type]).caption);
    case 'button':
      return str(obj(m.button).text);
    case 'interactive': {
      const i = obj(m.interactive);
      return str(obj(i.button_reply).title) ?? str(obj(i.list_reply).title);
    }
    default:
      return null;
  }
}

function parseTimestamp(value: unknown, now: Date): Date {
  const ms = Number(value) * 1000;
  // Uma data inválida ou no futuro não pode alargar a janela de resposta.
  return Number.isFinite(ms) && ms > 0 && ms <= now.getTime() ? new Date(ms) : now;
}
