import { z } from 'zod';

const limit = (value: number) => z.coerce.number().int().min(0).default(value);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3002),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  QUEUE_PREFIX: z.string().default('naus'),
  QUEUE_BACKOFF_MS: z.coerce.number().int().positive().default(2000),
  ADMIN_TOKEN: z.string().min(32),
  AI_PROVIDER: z.enum(['programmed', 'gemini']).default('programmed'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().min(1).default('gemini-3.1-flash-lite'),
  // O nível pago está bloqueado no código até haver aprovação expressa.
  GEMINI_TIER: z.literal('free').default('free'),
  AI_MAX_PER_MINUTE: limit(8),
  AI_MAX_PER_DAY: limit(200),
  AI_MAX_TOKENS_PER_DAY: limit(500_000),
  AI_MAX_PER_CONVERSATION_DAY: limit(25),
  REPLY_DELAY_MS: z.coerce.number().int().min(0).default(3000),
  WHATSAPP_MODE: z.enum(['simulated', 'live']).default('simulated'),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_GRAPH_VERSION: z.string().regex(/^v\d+\.\d+$/).default('v26.0'),
  WHATSAPP_VERIFY_TOKEN: z.string().min(16),
  WHATSAPP_APP_SECRET: z.string().min(16),
  WHATSAPP_PHONE_NUMBER_ID: z.string().min(1),
}).superRefine((e, ctx) => {
  const invalid = (name: string) => ctx.addIssue({ code: 'custom', path: [name] });
  if (e.AI_PROVIDER === 'gemini' && !e.GEMINI_API_KEY) invalid('GEMINI_API_KEY');
  // Com clientes reais não há IA: nem o fornecedor nem a chave podem estar configurados.
  if (e.NODE_ENV === 'production' || e.WHATSAPP_MODE === 'live') {
    if (e.AI_PROVIDER !== 'programmed') invalid('AI_PROVIDER');
    if (e.GEMINI_API_KEY) invalid('GEMINI_API_KEY');
  }
  if (e.WHATSAPP_MODE === 'live') {
    if (e.NODE_ENV !== 'production') invalid('NODE_ENV');
    if (!e.WHATSAPP_ACCESS_TOKEN) invalid('WHATSAPP_ACCESS_TOKEN');
    // Apanha valores inventados que tenham sobrado do modo simulado.
    if (!/^[0-9a-f]{32}$/i.test(e.WHATSAPP_APP_SECRET)) invalid('WHATSAPP_APP_SECRET');
    if (!/^[1-9]\d+$/.test(e.WHATSAPP_PHONE_NUMBER_ID)) invalid('WHATSAPP_PHONE_NUMBER_ID');
  }
});

export type Env = z.infer<typeof schema>;
export const ENV = Symbol('ENV');

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = schema.safeParse(source);
  if (!result.success) {
    // Só os nomes das variáveis, nunca os valores.
    const names = [...new Set(result.error.issues.map((i) => i.path.join('.')))];
    throw new Error(`Configuração inválida ou em falta: ${names.join(', ')}. Ver .env.example.`);
  }
  return result.data;
}
