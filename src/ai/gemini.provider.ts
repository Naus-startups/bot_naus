import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { AiError, type AiProvider, type AiRequest } from './ai.types.js';

const ReplySchema = z.object({
  reply: z.string().trim().min(1),
  handoff: z.boolean(),
  handoffReason: z.string().nullable(),
  lead: z.object({ interest: z.string(), summary: z.string() }).nullable(),
});

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    handoff: { type: 'boolean' },
    handoffReason: { type: ['string', 'null'] },
    lead: {
      anyOf: [
        {
          type: 'object',
          properties: { interest: { type: 'string' }, summary: { type: 'string' } },
          required: ['interest', 'summary'],
        },
        { type: 'null' },
      ],
    },
  },
  required: ['reply', 'handoff', 'handoffReason', 'lead'],
};

export class GeminiProvider implements AiProvider {
  readonly name = 'gemini';
  readonly trainsOnData: boolean;

  constructor(
    private readonly client: GoogleGenAI,
    readonly model: string,
    tier: 'free' | 'paid',
  ) {
    this.trainsOnData = tier === 'free';
  }

  async generate({ instructions, history }: AiRequest) {
    const interaction = await this.call(instructions, history);
    const usage = {
      inputTokens: interaction.usage?.total_input_tokens ?? 0,
      outputTokens: (interaction.usage?.total_output_tokens ?? 0) + (interaction.usage?.total_thought_tokens ?? 0),
    };
    const reply = interaction.status === 'completed' ? parseReply(interaction.output_text) : null;
    // Não se repete: voltaria a gastar quota com o mesmo resultado provável.
    if (!reply) throw new AiError('invalid_output', `Resposta inutilizável (${interaction.status}).`, false, usage);
    return { reply, usage };
  }

  private async call(instructions: string, history: AiRequest['history']) {
    try {
      return await this.client.interactions.create(
        {
          model: this.model,
          system_instruction: instructions,
          input: history.map((t) => ({
            type: t.role === 'customer' ? ('user_input' as const) : ('model_output' as const),
            content: [{ type: 'text' as const, text: t.text }],
          })),
          generation_config: { thinking_level: 'low', max_output_tokens: 1500 },
          response_format: { type: 'text', mime_type: 'application/json', schema: RESPONSE_SCHEMA },
          store: false,
          // Um pedido conta como um: sem continuações nem repetições escondidas que gastem quota.
          automatic_continuation: false,
        },
        { timeout: 30_000, maxRetries: 0 },
      );
    } catch (error) {
      // Sem o corpo do erro, que pode repetir texto do cliente.
      const status = (error as { status?: unknown }).status;
      if (status === 429) throw new AiError('rate_limited', 'Limite da Gemini API atingido.', true);
      if (typeof status === 'number' && status < 500 && status !== 408) {
        throw new AiError('rejected', `Erro ${status} da Gemini API.`);
      }
      throw new AiError('unavailable', `Gemini API indisponível (${status ?? 'sem ligação'}).`, true);
    }
  }
}

function parseReply(text: string | undefined) {
  try {
    return ReplySchema.parse(JSON.parse(text ?? ''));
  } catch {
    return null;
  }
}
