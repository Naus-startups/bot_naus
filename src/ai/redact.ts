const COMPANY_EMAIL = 'naus.digital.ao@gmail.com';

/**
 * Retira dados pessoais reconhecíveis antes de enviar texto para a IA. É uma redução,
 * não uma garantia: nomes e moradas em texto livre não são detetados.
 */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (m) => (m.toLowerCase() === COMPANY_EMAIL ? m : '[email]'))
    .replace(/\b[A-Z]{2}\d{2}(?:[ ]?[\dA-Z]{4}){3,7}(?:[ ]?[\dA-Z]{1,3})?\b/g, '[conta]')
    .replace(/\b\d{9}[A-Za-z]{2}\d{3}\b/g, '[documento]')
    .replace(/\+?\(?\d[\d\s().-]{7,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[número]' : m));
}
