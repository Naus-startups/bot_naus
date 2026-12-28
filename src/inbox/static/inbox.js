// O texto dos clientes entra sempre por textContent, nunca como HTML.
const $ = (id) => document.getElementById(id);
const KEY = 'naus-admin-token'; // sessionStorage: desaparece ao fechar o separador.
const MODES = { AI: 'Respostas automáticas', WAITING_HUMAN: 'À espera da equipa', HUMAN: 'Com a equipa' };
const STATUS = {
  PENDING: 'a enviar', SENDING: 'a enviar', SENT: 'enviada', DELIVERED: 'entregue', READ: 'lida',
  FAILED: 'não enviada', UNKNOWN: 'envio incerto, confirmar com o cliente', CANCELLED: 'cancelada',
};
let selected = null;
let current = null;
let clientId = null; // Mantém-se entre tentativas da mesma mensagem, para não a enviar duas vezes.
let timer;

async function api(path, method = 'GET', body) {
  const response = await fetch(`/admin${path}`, {
    method,
    headers: {
      authorization: `Bearer ${sessionStorage.getItem(KEY)}`,
      ...(body && { 'content-type': 'application/json' }),
    },
    body: body && JSON.stringify(body),
  });
  if (response.status === 401) {
    logout('Token inválido.');
    throw new Error('Sessão terminada.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error([data?.message ?? `Erro ${response.status}`].flat().join(' '));
  return data;
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
const nameOf = ({ identity: i }) => i.contact.name || i.username || i.phone || 'Cliente sem nome';
const time = (iso) => new Date(iso).toLocaleString('pt', { dateStyle: 'short', timeStyle: 'short' });
const needsTeam = (c) => c.mode === 'WAITING_HUMAN' || (c.mode === 'HUMAN' && c.lastMessage?.direction === 'INBOUND');

async function loadList() {
  const all = await api('/conversations');
  const waiting = all.filter(needsTeam).length;
  document.title = waiting ? `(${waiting}) Atendimento NAUS` : 'Atendimento NAUS';
  const mode = $('filter').value;
  const rows = mode ? await api(`/conversations?mode=${mode}`) : all;
  $('list').replaceChildren(
    ...rows.map((c) => {
      const button = el('button', '', needsTeam(c) ? 'waiting' : '');
      button.type = 'button';
      button.setAttribute('aria-current', String(c.id === selected));
      const last = c.lastMessage;
      button.append(
        el('strong', nameOf(c)),
        el('span', last ? last.text || `[${last.type}]` : '', 'preview'),
        el('small', `${needsTeam(c) ? 'Precisa de resposta' : MODES[c.mode]} · ${time(c.lastMessageAt)}`),
      );
      button.onclick = () => open(c.id);
      const item = el('li');
      item.append(button);
      return item;
    }),
  );
  if (!rows.length) $('list').append(el('li', 'Sem conversas.'));
}

async function loadChat() {
  if (!selected) return;
  const id = selected;
  const c = await api(`/conversations/${id}`);
  if (id !== selected) return;
  current = c;
  $('chat').hidden = false;
  $('name').textContent = nameOf(c);
  $('state').textContent = [
    c.identity.phone && `+${c.identity.phone}`,
    MODES[c.mode],
    c.handoffReason,
    !c.windowOpen && 'Passaram 24 horas: só pode responder quando o cliente voltar a escrever',
  ].filter(Boolean).join(' · ');
  $('mode').textContent = c.mode === 'HUMAN' ? 'Devolver ao automático' : 'Assumir conversa';
  $('send').disabled = !c.windowOpen;
  const box = $('messages');
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  box.replaceChildren(
    ...c.messages.map((m) => {
      const out = m.direction === 'OUTBOUND';
      const bad = m.status === 'FAILED' || m.status === 'UNKNOWN';
      const item = el('li', '', `${out ? 'out' : ''}${bad ? ' bad' : ''}`);
      const media = m.type !== 'text' ? `[${m.type}: ver no telemóvel ou pedir por escrito] ` : '';
      const author = { CUSTOMER: 'Cliente', AI: 'Automática', HUMAN: 'Equipa' }[m.author];
      item.append(
        el('span', media + (m.text ?? '')),
        el('small', [author, time(m.sentAt), out && STATUS[m.status]].filter(Boolean).join(' · ')),
      );
      return item;
    }),
  );
  if (atEnd) box.scrollTop = box.scrollHeight;
}

async function open(id) {
  if (id !== selected) {
    $('text').value = '';
    clientId = null;
  }
  selected = id;
  $('app').classList.add('open');
  await refresh();
  $('messages').scrollTop = $('messages').scrollHeight;
}

async function refresh() {
  clearTimeout(timer);
  try {
    await Promise.all([loadList(), loadChat()]);
    $('notice').textContent = '';
  } catch (error) {
    $('notice').textContent = error.message;
  }
  if (sessionStorage.getItem(KEY)) timer = setTimeout(refresh, 5000);
}

async function act(work) {
  try {
    await work();
    await refresh();
  } catch (error) {
    $('notice').textContent = error.message;
  }
}

function logout(message = '') {
  clearTimeout(timer);
  sessionStorage.removeItem(KEY);
  selected = current = clientId = null;
  $('list').replaceChildren();
  $('messages').replaceChildren();
  $('text').value = '';
  $('chat').hidden = true;
  $('app').hidden = true;
  $('app').classList.remove('open');
  $('login').hidden = false;
  $('login-error').textContent = message;
  document.title = 'Atendimento NAUS';
}

function start() {
  $('login').hidden = true;
  $('login-error').textContent = '';
  $('app').hidden = false;
  refresh();
}

$('login').onsubmit = (event) => {
  event.preventDefault();
  sessionStorage.setItem(KEY, $('token').value.trim());
  $('token').value = '';
  start();
};
$('logout').onclick = () => logout();
$('filter').onchange = refresh;
$('back').onclick = () => {
  $('app').classList.remove('open');
  selected = null;
  $('chat').hidden = true;
};
$('mode').onclick = () =>
  act(() => api(`/conversations/${selected}/${current.mode === 'HUMAN' ? 'release' : 'takeover'}`, 'POST'));
$('text').oninput = () => (clientId = null);
$('reply').onsubmit = (event) => {
  event.preventDefault();
  const text = $('text').value.trim();
  if (!text) return;
  clientId ??= crypto.randomUUID();
  $('send').disabled = true;
  act(async () => {
    await api(`/conversations/${selected}/messages`, 'POST', { text, clientId });
    $('text').value = '';
    clientId = null;
  }).finally(() => ($('send').disabled = !current?.windowOpen));
};
if (sessionStorage.getItem(KEY)) start();
