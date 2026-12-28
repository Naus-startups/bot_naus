import { expect, it } from 'vitest';
import { redact } from './redact.js';

it('retira dados pessoais reconhecíveis', () => {
  expect(redact('Sou ana.silva@mail.co.ao, tel +244 923 456 789')).toBe('Sou [email], tel [número]');
  expect(redact('BI 005123456LA041')).toBe('BI [documento]');
  expect(redact('IBAN AO06 0040 0000 1234 5678 1015 1')).toBe('IBAN [conta]');
});
it('mantém o que não é pessoal', () => {
  const text = 'Quero 3 sites até 2026-12-28, contacto naus.digital.ao@gmail.com';
  expect(redact(text)).toBe(text);
});
