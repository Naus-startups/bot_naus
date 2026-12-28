import { describe, expect, it } from 'vitest';
import type { InboundMessage } from '../channels/channel.types.js';
import { parseWhatsAppPayload } from './whatsapp.parser.js';

const now = new Date('2026-12-28T12:00:00Z');
const parse = (value: object, field = 'messages') =>
  parseWhatsAppPayload(
    { entry: [{ changes: [{ field, value: { metadata: { phone_number_id: '1' }, ...value } }] }] },
    '1',
    now,
  );
const message = (over: object) => parse({ messages: [{ id: 'm', from: '244', type: 'text', ...over }] });

describe('parseWhatsAppPayload', () => {
  it('extrai o texto, o nome e a data', () => {
    const [e] = parse({
      contacts: [{ wa_id: '244', profile: { name: 'Ana' } }],
      messages: [{ id: 'm', from: '244', type: 'text', timestamp: '1798455600', text: { body: 'Olá' } }],
    });
    expect(e).toMatchObject({ text: 'Olá', sentAt: '2026-12-28T11:00:00.000Z', sender: { name: 'Ana', phone: '244' } });
  });

  it('datas inválidas ou futuras passam a ser a hora atual', () => {
    for (const timestamp of ['x', undefined, '9999999999']) {
      expect((message({ timestamp })[0] as InboundMessage).sentAt).toBe(now.toISOString());
    }
  });

  it('lê legendas e botões', () => {
    expect(message({ type: 'image', image: { caption: 'foto' } })[0]).toMatchObject({ text: 'foto' });
    expect(message({ type: 'interactive', interactive: { button_reply: { title: 'Sim' } } })[0]).toMatchObject({ text: 'Sim' });
    expect(message({ type: 'audio', audio: {} })[0]).toMatchObject({ text: null });
  });

  it('ignora grupos, remetentes desconhecidos, outros números, outros campos e lixo', () => {
    expect(message({ group_id: 'g' })).toEqual([]);
    expect(message({ from: undefined })).toEqual([]);
    expect(parse({ metadata: { phone_number_id: '2' }, messages: [{ id: 'm', from: '1' }] })).toEqual([]);
    expect(parse({ messages: [{ id: 'm', from: '1' }] }, 'smb_message_echoes')).toEqual([]);
    for (const junk of [null, 1, { entry: 'x' }, { entry: [null, { changes: [3] }] }]) {
      expect(parseWhatsAppPayload(junk, '1')).toEqual([]);
    }
  });
});
