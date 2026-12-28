import { expect, it } from 'vitest';
import { FAILURE_TEXT, HANDOFF_TEXT, MEDIA_TEXT, MENU_TEXT, asksForHuman, programmedReply } from './programmed.js';

it.each(['Quero falar com uma pessoa', 'posso falar com alguém?', 'ATENDIMENTO HUMANO', 'falar com um atendente'])(
  'pede humano: %s',
  (t) => expect(asksForHuman(t)).toBe(true),
);
it.each(['Quero um site', 'a minha equipa precisa de um CRM', 'app para uma pessoa marcar consultas'])(
  'não pede humano: %s',
  (t) => expect(asksForHuman(t)).toBe(false),
);

it('responde ao menu e a palavras-chave', () => {
  expect(programmedReply(['1'], MENU_TEXT).reply).toContain('websites');
  expect(programmedReply(['Que serviços oferecem?'], null)).toMatchObject({ handoff: false });
  expect(programmedReply(['Quanto custa um site?'], null)).toMatchObject({ handoff: true, lead: { interest: 'Orçamento' } });
  expect(programmedReply(['5'], MENU_TEXT)).toMatchObject({ handoff: true });
});

it('mostra o menu uma vez e depois passa à equipa', () => {
  expect(programmedReply(['Olá'], null)).toMatchObject({ reply: MENU_TEXT, handoff: false });
  expect(programmedReply(['xpto'], MENU_TEXT)).toMatchObject({ reply: FAILURE_TEXT, handoff: true });
});

it('considera todas as mensagens seguidas', () => {
  expect(programmedReply(['Quanto custa um site?', 'Obrigado'], null)).toMatchObject({ handoff: true });
  expect(programmedReply(['5', 'por favor'], MENU_TEXT)).toMatchObject({ reply: HANDOFF_TEXT, handoff: true });
});

it('pede texto quando só recebe um ficheiro e, se insistir, passa à equipa', () => {
  expect(programmedReply([], null)).toMatchObject({ reply: MEDIA_TEXT, handoff: false });
  expect(programmedReply([], MEDIA_TEXT)).toMatchObject({ reply: FAILURE_TEXT, handoff: true });
});
