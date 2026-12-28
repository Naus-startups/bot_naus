import type { AiReply } from './ai.types.js';

/** Respostas sem IA: sem custos e sem enviar dados a terceiros. */
export const MENU_TEXT = `Olá! Sou o assistente automático da Naus Digital. Responda com um número:
1. Serviços
2. Pedir orçamento
3. Agenda+
4. Como trabalhamos
5. Falar com a equipa`;
export const HANDOFF_TEXT = 'Claro! Vou passar a conversa à nossa equipa, que continua consigo por aqui.';
export const FAILURE_TEXT =
  'De momento não consigo responder automaticamente. A nossa equipa vai continuar a conversa consigo por aqui.';
export const MEDIA_TEXT =
  'Ainda não consigo abrir áudios, imagens ou ficheiros. Escreva, por favor, a sua mensagem ou responda 5 para falar com a equipa.';
const QUOTE_TEXT =
  'Cada projeto é orçamentado à medida, conforme o âmbito, as plataformas e as integrações. Escreva aqui, por favor, o que precisa. A nossa equipa vai continuar a conversa consigo.';

const answer = (reply: string): AiReply => ({ reply, handoff: false, handoffReason: null, lead: null });
const handoff = (reply: string, handoffReason: string): AiReply => ({ reply, handoff: true, handoffReason, lead: null });

const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Garante que quem pede uma pessoa é atendido, com ou sem IA. */
export function asksForHuman(text: string): boolean {
  const t = normalize(text);
  return (
    /\b(falar|conversar|falo) com (um |uma |o |a )?(humano|pessoa|atendente|operador|operadora|alguem|agente|equipa)\b/.test(t) ||
    /\b(atendimento humano|atendente humano|pessoa real)\b/.test(t)
  );
}

export const humanRequested = () => handoff(HANDOFF_TEXT, 'O cliente pediu uma pessoa');

/**
 * `texts` são as mensagens do cliente ainda sem resposta, por ordem: um pedido não se perde
 * por ser seguido de um "obrigado". `previous` é a última mensagem que o cliente recebeu.
 */
export function programmedReply(texts: string[], previous: string | null): AiReply {
  const text = texts.join('\n').trim();
  const t = normalize(text);
  const option = texts.map((x) => /^([1-5])[.)]?$/.exec(normalize(x))?.[1]).findLast(Boolean);

  if (option === '5') return humanRequested();
  if (option === '2' || /\b(orcamentos?|precos?|custam?|custos?|quanto|valor(es)?|propostas?)\b/.test(t)) {
    return {
      ...handoff(QUOTE_TEXT, 'Pedido de orçamento'),
      lead: { interest: 'Orçamento', summary: option ? 'Pediu orçamento pelo menu.' : text },
    };
  }
  if (option === '3' || /\bagenda\b/.test(t)) {
    return answer(
      'O Agenda+ é o nosso sistema de marcações: o espaço gere a agenda e os clientes, e os clientes marcam em segundos pelo aplicativo. Para falar com a equipa, responda 5.',
    );
  }
  if (option === '4' || /\bcomo (trabalham|funciona)\b/.test(t)) {
    return answer(
      'Começamos por uma conversa para perceber o negócio. Seguem-se a proposta, o design, o desenvolvimento, o lançamento e o suporte contínuo. Para pedir um orçamento, responda 2.',
    );
  }
  if (option === '1' || /\b(servicos?|fazem|oferecem|sites?|websites?|aplicativos?|apps?|sistemas?|automacao)\b/.test(t)) {
    return answer(
      'Fazemos aplicativos móveis e desktop, websites e plataformas digitais, sistemas de gestão (ERP e CRM), automação de processos e identidade visual. Para pedir um orçamento, responda 2. Para falar com a equipa, responda 5.',
    );
  }
  // Já viu o menu e continua sem resposta: passa a uma pessoa em vez de o repetir.
  if (previous === MENU_TEXT || previous === MEDIA_TEXT) return handoff(FAILURE_TEXT, 'Sem resposta automática adequada');
  return answer(text ? MENU_TEXT : MEDIA_TEXT);
}
