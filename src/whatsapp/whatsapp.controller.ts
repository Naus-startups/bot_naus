import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Inject,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { secureEquals } from '../common/secure-compare.js';
import { ENV, type Env } from '../config/env.js';
import { QueueService } from '../queue/queue.service.js';
import { MetaSignatureGuard } from './meta-signature.guard.js';
import { isWhatsAppPayload, parseWhatsAppPayload } from './whatsapp.parser.js';

@Controller('webhooks/whatsapp')
export class WhatsAppController {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly queue: QueueService,
  ) {}

  /** Verificação feita pela Meta ao guardar o Callback URL. */
  @Get()
  @Header('Content-Type', 'text/plain')
  verify(
    @Query('hub.mode') mode?: unknown,
    @Query('hub.verify_token') token?: unknown,
    @Query('hub.challenge') challenge?: unknown,
  ): string {
    if (mode !== 'subscribe' || typeof token !== 'string' || !secureEquals(token, this.env.WHATSAPP_VERIFY_TOKEN)) {
      throw new ForbiddenException();
    }
    if (typeof challenge !== 'string' || !challenge) throw new BadRequestException();
    return challenge;
  }

  /** Só confirma à Meta depois de os eventos estarem na fila. Se falhar, a Meta reenvia. */
  @Post()
  @HttpCode(200)
  @UseGuards(MetaSignatureGuard)
  async receive(@Body() body: unknown) {
    if (!isWhatsAppPayload(body)) throw new BadRequestException();
    const events = parseWhatsAppPayload(body, this.env.WHATSAPP_PHONE_NUMBER_ID);
    for (const event of events) await this.queue.inbound(event);
    return { received: events.length };
  }
}
