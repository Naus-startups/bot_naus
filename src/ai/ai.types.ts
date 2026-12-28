export interface AiTurn {
  role: 'customer' | 'business';
  text: string;
}

export interface AiRequest {
  instructions: string;
  /** Por ordem cronológica; começa e acaba no cliente. */
  history: AiTurn[];
}

export interface AiReply {
  reply: string;
  handoff: boolean;
  handoffReason: string | null;
  lead: { interest: string; summary: string } | null;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

/** Contrato de um fornecedor de IA. Os canais nunca dependem de um fornecedor concreto. */
export interface AiProvider {
  readonly name: string;
  readonly model: string;
  /** true = o fornecedor pode usar os conteúdos para melhorar produtos: proibido para clientes reais. */
  readonly trainsOnData: boolean;
  generate(request: AiRequest): Promise<{ reply: AiReply; usage: AiUsage }>;
}

/** null = IA desligada, só respostas programadas. */
export const AI_PROVIDER = Symbol('AI_PROVIDER');

export type AiErrorCode = 'disabled' | 'privacy' | 'quota' | 'rate_limited' | 'unavailable' | 'rejected' | 'invalid_output';

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    readonly retryable = false,
    readonly usage?: AiUsage,
  ) {
    super(message);
  }
}
