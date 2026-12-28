import { type CanActivate, type ExecutionContext, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { ENV, type Env } from '../config/env.js';
import { secureEquals } from './secure-compare.js';

/** Protege a API de administração com `Authorization: Bearer <ADMIN_TOKEN>`. */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(@Inject(ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<Request>().headers.authorization ?? '';
    if (!header.startsWith('Bearer ') || !secureEquals(header.slice(7), this.env.ADMIN_TOKEN)) {
      throw new UnauthorizedException();
    }
    return true;
  }
}
