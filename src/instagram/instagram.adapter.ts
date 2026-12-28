import { Injectable, Module } from '@nestjs/common';
import { type ChannelAdapter, ChannelSendError, DAY_MS } from '../channels/channel.types.js';

/** Preparado, mas sem integração: não há webhook nem envio. */
@Injectable()
export class InstagramAdapter implements ChannelAdapter {
  readonly channel = 'INSTAGRAM' as const;
  readonly available = false;
  readonly maxTextLength = 1000;
  readonly replyWindowMs = DAY_MS;
  readonly formatHint = 'Texto simples, sem formatação.';

  isSimulated() {
    return false;
  }

  async sendText(): Promise<never> {
    throw new ChannelSendError('rejected', 'Instagram ainda não está integrado.');
  }
}

@Module({ providers: [InstagramAdapter], exports: [InstagramAdapter] })
export class InstagramModule {}
