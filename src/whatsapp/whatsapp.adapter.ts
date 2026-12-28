import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ChannelAdapter, ChannelSendError, DAY_MS, type Recipient } from '../channels/channel.types.js';
import { ENV, type Env } from '../config/env.js';

/** Limites e indisponibilidades em que a Meta diz não ter aceitado a mensagem. */
const RETRYABLE_CODES = [4, 80007, 130429, 131016, 131056, 131057, 133004];
/** Falhas antes de haver ligação: o pedido não chegou a sair. */
const NOT_CONNECTED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'];

/** Em modo `simulated` não contacta a Meta. Em `live` envia pela WhatsApp Cloud API. */
@Injectable()
export class WhatsAppAdapter implements ChannelAdapter {
  private readonly logger = new Logger(WhatsAppAdapter.name);
  readonly channel = 'WHATSAPP' as const;
  readonly available = true;
  readonly maxTextLength = 4096;
  readonly replyWindowMs = DAY_MS;
  readonly formatHint = 'Formatação do WhatsApp: *negrito* com um só asterisco. Sem títulos, tabelas ou Markdown.';

  constructor(@Inject(ENV) private readonly env: Env) {}

  isSimulated(externalId: string) {
    return this.env.WHATSAPP_MODE === 'simulated' && externalId.startsWith('wamid.sim.');
  }

  async sendText(to: Recipient, text: string): Promise<{ externalId: string }> {
    if (!to.phone && !to.userId) throw new ChannelSendError('rejected', 'Destinatário sem número nem ID.');
    if (this.env.WHATSAPP_MODE !== 'live') {
      this.logger.log(`[SIMULADO] mensagem com ${text.length} caracteres`);
      return { externalId: `sim.${randomUUID()}` };
    }

    const { status, ok, body } = await this.post({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...(to.phone ? { to: to.phone } : { recipient: to.userId }),
      type: 'text',
      text: { body: text, preview_url: false },
    });
    if (ok) {
      const externalId = body?.messages?.[0]?.id;
      if (!externalId) throw new ChannelSendError('unknown', 'A Meta aceitou o pedido sem devolver o ID.');
      return { externalId };
    }

    // Só os códigos: a mensagem de erro pode repetir dados do cliente.
    const code = body?.error?.code;
    const reason = `Erro ${status} da Cloud API (código ${code ?? '?'}).`;
    if (status === 429 || (code !== undefined && RETRYABLE_CODES.includes(code))) {
      throw new ChannelSendError('retryable', reason);
    }
    throw new ChannelSendError(status >= 500 ? 'unknown' : 'rejected', reason);
  }

  private async post(payload: object) {
    const { WHATSAPP_GRAPH_VERSION: version, WHATSAPP_PHONE_NUMBER_ID: id, WHATSAPP_ACCESS_TOKEN: token } = this.env;
    try {
      const response = await fetch(`https://graph.facebook.com/${version}/${id}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await response.json().catch(() => null)) as {
        messages?: { id?: string }[];
        error?: { code?: number };
      } | null;
      return { status: response.status, ok: response.ok, body };
    } catch (error) {
      const code = (error as { cause?: { code?: string } }).cause?.code ?? '';
      const kind = NOT_CONNECTED.includes(code) ? 'retryable' : 'unknown';
      throw new ChannelSendError(kind, `Sem resposta da Cloud API (${code || (error as Error).name}).`);
    }
  }
}
