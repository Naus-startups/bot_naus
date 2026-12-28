import { GoogleGenAI } from '@google/genai';
import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import { AdminGuard } from '../common/admin.guard.js';
import { ENV, type Env } from '../config/env.js';
import { AiService } from './ai.service.js';
import { AI_PROVIDER, type AiProvider } from './ai.types.js';
import { GeminiProvider } from './gemini.provider.js';

@Controller('admin/ai')
@UseGuards(AdminGuard)
export class AiController {
  constructor(private readonly ai: AiService) {}

  @Get('usage')
  usage() {
    return this.ai.usage();
  }
}

/** Para acrescentar um fornecedor: implementar AiProvider e juntá-lo aqui e em env.ts. */
@Module({
  controllers: [AiController],
  providers: [
    AiService,
    {
      provide: AI_PROVIDER,
      inject: [ENV],
      useFactory: (env: Env): AiProvider | null =>
        env.AI_PROVIDER === 'gemini'
          ? new GeminiProvider(new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }), env.GEMINI_MODEL, env.GEMINI_TIER)
          : null,
    },
  ],
  exports: [AiService],
})
export class AiModule {}
