import { createHmac } from 'node:crypto';
import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  type RawBodyRequest,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { secureEquals } from '../common/secure-compare.js';
import { ENV, type Env } from '../config/env.js';

/** X-Hub-Signature-256 é o HMAC-SHA256 do corpo bruto com o App Secret. */
export function signBody(body: Buffer | string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

@Injectable()
export class MetaSignatureGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<RawBodyRequest<Request>>();
    const received = req.headers['x-hub-signature-256'];
    if (
      typeof received !== 'string' ||
      !req.rawBody ||
      !secureEquals(received, signBody(req.rawBody, this.env.WHATSAPP_APP_SECRET))
    ) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
