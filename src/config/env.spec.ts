import { expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  DATABASE_URL: 'postgresql://x',
  REDIS_URL: 'redis://x',
  ADMIN_TOKEN: 'a'.repeat(32),
  WHATSAPP_VERIFY_TOKEN: 'v'.repeat(16),
  WHATSAPP_APP_SECRET: '0123456789abcdef0123456789abcdef',
  WHATSAPP_PHONE_NUMBER_ID: '111',
};
const live = { ...base, NODE_ENV: 'production', WHATSAPP_MODE: 'live', WHATSAPP_ACCESS_TOKEN: 'segredo-abc' };

it('por defeito não há IA nem envio real', () => {
  expect(loadEnv(base)).toMatchObject({ AI_PROVIDER: 'programmed', WHATSAPP_MODE: 'simulated' });
});

it('aceita a configuração de produção sem IA', () => {
  expect(loadEnv(live)).toMatchObject({ AI_PROVIDER: 'programmed', WHATSAPP_MODE: 'live' });
});

it('aceita o Gemini gratuito só em desenvolvimento simulado', () => {
  const gemini = { AI_PROVIDER: 'gemini', GEMINI_API_KEY: 'k' };
  expect(loadEnv({ ...base, ...gemini })).toMatchObject({ AI_PROVIDER: 'gemini' });
  expect(() => loadEnv({ ...base, ...gemini, NODE_ENV: 'production' })).toThrow('AI_PROVIDER');
  expect(() => loadEnv({ ...live, ...gemini })).toThrow('AI_PROVIDER');
});

it.each([
  ['chave Gemini em produção', { GEMINI_API_KEY: 'k' }, 'GEMINI_API_KEY'],
  ['nível pago', { GEMINI_TIER: 'paid' }, 'GEMINI_TIER'],
  ['live fora de produção', { NODE_ENV: 'development' }, 'NODE_ENV'],
  ['live sem token', { WHATSAPP_ACCESS_TOKEN: '' }, 'WHATSAPP_ACCESS_TOKEN'],
  ['App Secret inventado', { WHATSAPP_APP_SECRET: 'segredo-inventado' }, 'WHATSAPP_APP_SECRET'],
  ['número por preencher', { WHATSAPP_PHONE_NUMBER_ID: '000000000000000' }, 'WHATSAPP_PHONE_NUMBER_ID'],
])('impede o arranque: %s', (_name, over, variable) => {
  expect(() => loadEnv({ ...live, ...over })).toThrow(variable);
});

it('os erros nunca mostram valores', () => {
  expect(() => loadEnv({ ...live, ADMIN_TOKEN: 'curto' })).toThrow(/^(?!.*(curto|segredo-abc)).*ADMIN_TOKEN/);
});
