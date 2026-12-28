import type { NestApplicationOptions } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';

/** Usado pelo servidor e pelos testes. O corpo bruto é preciso para validar a assinatura da Meta. */
export const appOptions: NestApplicationOptions = { rawBody: true };

export function configureApp(app: NestExpressApplication) {
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Strict-Transport-Security': 'max-age=31536000',
      // As respostas da administração contêm dados de clientes.
      'Cache-Control': 'no-store',
    });
    next();
  });
  // Os webhooks da Meta podem chegar a 3 MB.
  app.useBodyParser('json', { limit: '3mb' });
  app.enableShutdownHooks();
}
