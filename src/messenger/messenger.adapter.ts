import { Injectable, Module } from '@nestjs/common';
import { type ChannelAdapter, ChannelSendError, DAY_MS } from '../channels/channel.types.js';

/** Preparado, mas sem integração: não há webhook nem envio. */
@Injectable()
export class MessengerAdapter implements ChannelAdapter {
  readonly channel = 'MESSENGER' as const;
  readonly available = false;
  readonly maxTextLength = 2000;
  readonly replyWindowMs = DAY_MS;
  readonly formatHint = 'Texto simples, sem formatação.';

  isSimulated() {
    return false;
  }

  async sendText(): Promise<never> {
    throw new ChannelSendError('rejected', 'Messenger ainda não está integrado.');
  }
}

@Module({ providers: [MessengerAdapter], exports: [MessengerAdapter] })
export class MessengerModule {}
