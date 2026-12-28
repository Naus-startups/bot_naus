import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../config/env.js';
import type { AiCallOutcome } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AI_PROVIDER, AiError, type AiErrorCode, type AiProvider, type AiReply, type AiRequest } from './ai.types.js';
import { redact } from './redact.js';

const OUTCOMES: Partial<Record<AiErrorCode, AiCallOutcome>> = {
  rate_limited: 'RATE_LIMITED',
  rejected: 'REJECTED',
  invalid_output: 'INVALID_OUTPUT',
};

interface Counters {
  minute: number;
  day: number;
  tokens: number;
  conversation: number;
  limited_minute: number;
  limited_recent: number;
}

/** Único caminho até ao fornecedor: aplica proteção de dados, quotas e registo de consumo. */
@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);

  constructor(
    @Inject(AI_PROVIDER) private readonly provider: AiProvider | null,
    @Inject(ENV) private readonly env: Env,
    private readonly prisma: PrismaService,
  ) {}

  /** `simulated`: todas as mensagens vêm do simulador, nenhuma de um cliente real. */
  async generate(request: AiRequest, context: { conversationId: string; simulated: boolean }): Promise<AiReply> {
    const provider = this.provider;
    if (!provider) throw new AiError('disabled', 'IA desligada.');
    if (provider.trainsOnData && !context.simulated) {
      throw new AiError('privacy', 'Nível gratuito: mensagens de clientes reais não são enviadas para a IA.');
    }

    const callId = await this.reserve(provider, context.conversationId);
    try {
      const history = request.history.map((t) => ({ ...t, text: redact(t.text) }));
      const { reply, usage } = await provider.generate({ ...request, history });
      await this.prisma.aiCall.update({ where: { id: callId }, data: { outcome: 'OK', ...usage } });
      return reply;
    } catch (error) {
      const known = error instanceof AiError ? error : null;
      const outcome = (known && OUTCOMES[known.code]) ?? 'UNAVAILABLE';
      await this.prisma.aiCall.updateMany({
        where: { id: callId, outcome: 'STARTED' },
        data: { outcome, ...known?.usage },
      });
      throw error;
    }
  }

  /** Conta e reserva numa só operação, para que pedidos em paralelo não ultrapassem os limites. */
  private async reserve(provider: AiProvider, conversationId: string): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(727001)`;
      // A Google repõe a quota diária à meia-noite do Pacífico.
      const [c] = await tx.$queryRaw<Counters[]>`
        SELECT count(*) FILTER (WHERE "createdAt" > now() - interval '1 minute')::int AS minute,
               count(*) FILTER (WHERE today)::int AS day,
               coalesce(sum("inputTokens" + "outputTokens") FILTER (WHERE today), 0)::int AS tokens,
               count(*) FILTER (WHERE today AND "conversationId" = ${conversationId})::int AS conversation,
               count(*) FILTER (WHERE outcome = 'RATE_LIMITED' AND "createdAt" > now() - interval '1 minute')::int AS limited_minute,
               count(*) FILTER (WHERE outcome = 'RATE_LIMITED' AND "createdAt" > now() - interval '15 minutes')::int AS limited_recent
          FROM (SELECT *, "createdAt" >= date_trunc('day', now(), 'America/Los_Angeles') AS today
                  FROM ai_calls WHERE "createdAt" > now() - interval '25 hours') calls`;
      const { env } = this;
      if (c!.day >= env.AI_MAX_PER_DAY) throw new AiError('quota', 'Limite diário de pedidos atingido.');
      if (c!.tokens >= env.AI_MAX_TOKENS_PER_DAY) throw new AiError('quota', 'Limite diário de tokens atingido.');
      if (c!.conversation >= env.AI_MAX_PER_CONVERSATION_DAY) {
        throw new AiError('quota', 'Limite diário desta conversa atingido.');
      }
      // A Google continua a recusar: não vale a pena fazer o cliente esperar.
      if (c!.limited_recent >= 3) throw new AiError('quota', 'Quota da Gemini API esgotada.');
      if (c!.limited_minute > 0) throw new AiError('quota', 'Em pausa após um limite da Gemini API.', true);
      if (c!.minute >= env.AI_MAX_PER_MINUTE) throw new AiError('quota', 'Limite por minuto atingido.', true);

      const call = await tx.aiCall.create({
        data: { conversationId, provider: provider.name, model: provider.model, outcome: 'STARTED' },
      });
      return call.id;
    });
  }

  async usage() {
    const days = await this.prisma.$queryRaw`
      SELECT to_char("createdAt" AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD') AS day, provider, model,
             count(*)::int AS requests,
             count(*) FILTER (WHERE outcome = 'OK')::int AS ok,
             count(*) FILTER (WHERE outcome = 'RATE_LIMITED')::int AS "rateLimited",
             count(*) FILTER (WHERE outcome NOT IN ('OK', 'RATE_LIMITED', 'STARTED'))::int AS errors,
             sum("inputTokens")::int AS "inputTokens", sum("outputTokens")::int AS "outputTokens"
        FROM ai_calls WHERE "createdAt" > now() - interval '30 days'
       GROUP BY 1, 2, 3 ORDER BY 1 DESC`;
    const { env, provider } = this;
    return {
      provider: provider?.name ?? null,
      model: provider?.model ?? null,
      realCustomersAllowed: !!provider && !provider.trainsOnData,
      limits: {
        perMinute: env.AI_MAX_PER_MINUTE,
        perDay: env.AI_MAX_PER_DAY,
        tokensPerDay: env.AI_MAX_TOKENS_PER_DAY,
        perConversationDay: env.AI_MAX_PER_CONVERSATION_DAY,
      },
      days,
    };
  }

  logFallback(error: unknown) {
    // IA desligada é o funcionamento normal em produção, não um problema.
    if (error instanceof AiError && error.code === 'disabled') return;
    const reason = error instanceof AiError ? `${error.code}: ${error.message}` : 'erro inesperado';
    this.logger.warn(`Resposta programada (${reason})`);
  }
}
