import { join } from 'node:path';
import { Controller, Get, Res } from '@nestjs/common';
import type { Response } from 'express';

const STATIC = join(import.meta.dirname, 'static');

/** Painel da equipa. A página é pública mas vazia: os dados vêm da API, que exige o token. */
@Controller('inbox')
export class InboxController {
  @Get()
  page(@Res() res: Response) {
    res.sendFile('inbox.html', { root: STATIC, cacheControl: false });
  }

  @Get('inbox.js')
  script(@Res() res: Response) {
    res.sendFile('inbox.js', { root: STATIC, cacheControl: false });
  }

  @Get('inbox.css')
  style(@Res() res: Response) {
    res.sendFile('inbox.css', { root: STATIC, cacheControl: false });
  }
}
