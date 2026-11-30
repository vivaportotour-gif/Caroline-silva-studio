import { assets } from './assets.mjs';

const zone = 'America/Sao_Paulo';
const weekdays = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const seed = {
  services: [
    ['tips', 'Expert Tips', 'Alongamentos', 120, 130],
    ['f1', 'Molde F1', 'Alongamentos', 120, 120],
    ['fibra', 'Fibra de vidro', 'Alongamentos', 150, 150],
    ['manicure', 'Manicure', 'Mãos e pés', 45, 35],
    ['pedicure', 'Pedicure', 'Mãos e pés', 45, 40],
    ['combo', 'Manicure e pedicure', 'Mãos e pés', 90, 65],
    ['cilios', 'Cílios tufinho', 'Olhar', 45, 55],
  ].map(([id, name, group, duration, price]) => ({ id, name, group, duration, price, active: true })),
  schedule: weekdays.map((day, i) => ({ day, open: i > 0, start: '09:00', end: '18:00', breakStart: '', breakEnd: '' })),
  config: { live: false, phone: '', instagram: '', address: '', fee: 0, pix: '' },
  blocks: [], bookings: [], clients: [], expenses: [], owner: '',
};
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (min) => [Math.floor(min / 60), min % 60].map((n) => String(n).padStart(2, '0')).join(':');
const digits = (x) => String(x ?? '').replace(/\D/g, '');
const clean = (x, length = 100) => String(x ?? '').trim().slice(0, length);
function validDate(day) {
  return typeof day === 'string' && datePattern.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
}
function localNow() {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(new Date()).split(' ');
  return { date: parts[0], time: parts[1] };
}
function slots(state, day, service) {
  const now = localNow();
  if (!validDate(day) || day < now.date || !service?.active) return [];
  const hours = state.schedule[new Date(day + 'T12:00:00Z').getUTCDay()];
  if (!hours.open) return [];
  const occupied = [
    ...state.blocks.filter((entry) => entry.date === day),
    ...state.bookings.filter((entry) => entry.date === day && entry.status !== 'cancelled'),
  ];
  if (hours.breakStart) occupied.push({ start: minutes(hours.breakStart), end: minutes(hours.breakEnd) });
  const available = [];
  for (let start = minutes(hours.start); start + service.duration <= minutes(hours.end); start += 15) {
    const end = start + service.duration;
    if (day === now.date && start <= minutes(now.time)) continue;
    if (occupied.some((entry) => start < entry.end && end > entry.start)) continue;
    available.push(clock(start));
  }
  return available;
}
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function money(value) {
  if (value === '' || value === null || !Number.isFinite(Number(value)) || +value < 0 || +value > 100000) fail('Informe um valor válido.');
  return Math.round(Number(value) * 100) / 100;
}
function adminFor(request, env, state) {
  const id = request.headers.get('oai-authenticated-user-id');
  const email = request.headers.get('oai-authenticated-user-email')?.toLowerCase();
  if (env.ADMIN_EMAIL) return Boolean(id && email === env.ADMIN_EMAIL.trim().toLowerCase());
  return Boolean(id && state.owner === id);
}
async function readState(db) {
  await db.prepare('INSERT OR IGNORE INTO studio_state (id,value) VALUES (1,?)').bind(JSON.stringify(seed)).run();
  return db.prepare('SELECT revision,value FROM studio_state WHERE id = 1').first();
}
async function update(db, changes) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const row = await readState(db);
    const state = JSON.parse(row.value);
    const result = changes(state);
    const serialized = JSON.stringify(state);
    if (new TextEncoder().encode(serialized).length > 900000) fail('A agenda atingiu o limite desta versão. Entre em contato com a administração.', 507);
    const saved = await db.prepare('UPDATE studio_state SET value=?, revision=revision+1 WHERE id=1 AND revision=?')
      .bind(serialized, row.revision).run();
    if (saved.meta.changes === 1) return result;
  }
  fail('A agenda mudou enquanto você preenchia. Tente novamente.', 409);
}
function addBooking(state, input, admin = false) {
  const service = state.services.find((item) => item.id === input.service);
  const name = clean(input.name);
  const phone = digits(input.phone);
  if (name.length < 2 || !/^(?:55)?\d{10,11}$/.test(phone)) fail('Informe seu nome e um WhatsApp com DDD.');
  if (!slots(state, input.date, service).includes(input.time)) fail('Esse horário não está mais disponível. Escolha outro.', 409);
  if (!admin && input.demo !== !state.config.live) fail('A disponibilidade da agenda mudou. Feche a reserva e comece novamente.');
  const fee = Math.round(service.price * state.config.fee) / 100;
  const start = minutes(input.time);
  const entry = {
    id: crypto.randomUUID().slice(0, 8).toUpperCase(), name, phone, service: service.name, date: input.date,
    time: input.time, start, end: start + service.duration, price: service.price, fee,
    status: fee && !admin ? 'pending' : 'confirmed', demo: !state.config.live,
  };
  state.bookings.push(entry);
  if (!entry.demo && !state.clients.some((client) => client.phone.replace(/^55(?=\d{10,11}$)/, '') === phone.replace(/^55(?=\d{10,11}$)/, ''))) {
    state.clients.push({ id: crypto.randomUUID(), name, phone, birthday: '' });
  }
  return entry;
}
function adminChange(state, input) {
  const { action, id } = input;
  if (action === 'status') {
    const booking = state.bookings.find((entry) => entry.id === id);
    if (!booking || !['confirmed','completed','cancelled'].includes(input.status) ||
      !({ pending: ['confirmed','cancelled'], confirmed: ['completed','cancelled'] }[booking.status] ?? []).includes(input.status)) fail('A ação não está disponível.');
    booking.status = input.status;
  } else if (action === 'book') {
    addBooking(state, input, true);
  } else if (action === 'service') {
    const name = clean(input.name);
    const group = clean(input.group, 50);
    const duration = Number(input.duration);
    if (!name || !group || !Number.isInteger(duration) || duration < 15 || duration > 720) fail('Informe nome, categoria e duração entre 15 e 720 minutos.');
    const service = { id: id || crypto.randomUUID(), name, group, duration, price: money(input.price), active: input.active === true };
    const index = state.services.findIndex((entry) => entry.id === id);
    if (index < 0) state.services.push(service);
    else state.services[index] = service;
  } else if (action === 'schedule') {
    if (!Array.isArray(input.schedule) || input.schedule.length !== 7) fail('Confira todos os dias da semana.');
    state.schedule = input.schedule.map((entry, i) => {
      const { start, end, breakStart, breakEnd } = entry;
      if (!timePattern.test(start) || !timePattern.test(end) || start >= end ||
        ((breakStart || breakEnd) && (!timePattern.test(breakStart) || !timePattern.test(breakEnd) ||
          breakStart < start || breakEnd > end || breakStart >= breakEnd))) fail('Confira o horário de atendimento e o intervalo de ' + weekdays[i] + '.');
      return { day: weekdays[i], open: entry.open === true, start, end, breakStart, breakEnd };
    });
  } else if (action === 'block') {
    const { date, start, end } = input;
    if (!validDate(date) || !timePattern.test(start) || !timePattern.test(end) || start >= end) fail('Confira a data e o intervalo do bloqueio.');
    const block = { id: crypto.randomUUID(), date, start: minutes(start), end: minutes(end), reason: clean(input.reason) };
    if (state.bookings.some((b) => b.date === date && ['pending','confirmed'].includes(b.status) && block.start < b.end && block.end > b.start)) fail('Há um agendamento nesse intervalo. Remarque ou cancele antes de bloquear.');
    state.blocks.push(block);
  } else if (action === 'unblock') {
    state.blocks = state.blocks.filter((entry) => entry.id !== id);
  } else if (action === 'client') {
    const name = clean(input.name);
    const phone = digits(input.phone);
    const birthday = clean(input.birthday);
    if (!name || !/^(?:55)?\d{10,11}$/.test(phone) || (birthday && !validDate(birthday))) fail('Confira os dados da cliente.');
    const entry = { id: id || crypto.randomUUID(), name, phone, birthday };
    const index = state.clients.findIndex((client) => client.id === id);
    if (index < 0) state.clients.push(entry);
    else state.clients[index] = entry;
  } else if (action === 'expense') {
    const name = clean(input.name);
    if (!name || !validDate(input.date)) fail('Informe a descrição e a data.');
    state.expenses.push({ id: crypto.randomUUID(), name, date: input.date, amount: money(input.amount) });
  } else if (action === 'config') {
    const phone = digits(input.phone);
    const fee = Number(input.fee);
    const pix = clean(input.pix, 160);
    if (phone && !/^55\d{10,11}$/.test(phone)) fail('Use o código 55 e o DDD no WhatsApp.');
    if (!Number.isFinite(fee) || fee < 0 || fee > 100 || (fee && (!pix || !phone))) fail('Para cobrar sinal, informe a porcentagem, a chave Pix e o WhatsApp.');
    if (input.live && (!phone || !state.schedule.some((d) => d.open) || !state.services.some((s) => s.active))) fail('Informe o WhatsApp e mantenha um dia e serviço ativos para abrir a agenda.');
    if (input.live && !state.config.live) state.bookings = state.bookings.filter((b) => !b.demo);
    state.config = { live: input.live === true, phone, fee, pix, address: clean(input.address, 200), instagram: clean(input.instagram, 30).replace(/[^a-zA-Z0-9._]/g, '') };
  } else fail('Ação indisponível.', 404);
}
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
async function api(request, env, url) {
  const path = url.pathname;
  if (request.method === 'POST' && request.headers.get('Origin') !== url.origin) fail('Solicitação inválida.', 403);
  if (request.method === 'POST' && !request.headers.get('Content-Type')?.startsWith('application/json')) fail('Formato inválido.', 415);
  const readBody = async () => {
    const body = await request.text();
    if (body.length > 16000) fail('Dados muito longos.', 413);
    try { return JSON.parse(body); } catch { fail('Dados inválidos.'); }
  };
  if (path === '/api/book' && request.method === 'POST') {
    const input = await readBody();
    return json(await update(env.DB, (state) => {
      const booking = addBooking(state, input);
      return { ...booking, pix: booking.fee && !booking.demo ? state.config.pix : undefined };
    }), 201);
  }
  if (path === '/api/admin' && request.method === 'POST') {
    const input = await readBody();
    return json(await update(env.DB, (state) => {
      if (!adminFor(request, env, state)) fail('Acesso restrito à proprietária.', 403);
      adminChange(state, input);
      return { ok: true };
    }));
  }
  if (request.method !== 'GET') fail('Método indisponível.', 405);
  const row = await readState(env.DB);
  const state = JSON.parse(row.value);
  if (path === '/api/public') {
    const { live, phone, fee, address, instagram } = state.config;
    return json({ now: localNow().date, services: state.services.filter((s) => s.active), schedule: state.schedule, config: { live, phone, fee, address, instagram } });
  }
  if (path === '/api/slots') {
    const service = state.services.find((item) => item.id === url.searchParams.get('service'));
    const date = url.searchParams.get('date');
    if (date) return json({ slots: slots(state, date, service) });
    const month = url.searchParams.get('month');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '')) fail('Mês inválido.');
    const days = Array.from({length: 31}, (_, i) => i + 1).filter((day) => slots(state, month + '-' + String(day).padStart(2, '0'), service).length);
    return json({ days });
  }
  if (path === '/api/admin') {
    const id = request.headers.get('oai-authenticated-user-id');
    if (!id) fail('Entre com sua conta para acessar o painel.', 401);
    if (!env.ADMIN_EMAIL && !state.owner) {
      return json(await update(env.DB, (next) => {
        if (next.owner && next.owner !== id) fail('Acesso restrito à proprietária.', 403);
        next.owner = id;
        const { owner, ...view } = next;
        return view;
      }));
    }
    if (!adminFor(request, env, state)) fail('Acesso restrito à proprietária.', 403);
    const { owner, ...view } = state;
    return json(view);
  }
  fail('Página indisponível.', 404);
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return await api(request, env, url);
      const asset = assets[url.pathname === '/admin' ? '/' : url.pathname];
      if (!asset) return new Response('Página não encontrada', { status: 404 });
      return new Response(asset.binary ? Uint8Array.from(atob(asset.data), (c) => c.charCodeAt(0)) : asset.data, {
        headers: { 'Content-Type': asset.type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin',
          'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" },
      });
    } catch (error) {
      if (!error.status) console.error(error);
      return json({ error: error.status ? error.message : 'Não foi possível acessar a agenda agora. Tente novamente.' }, error.status || 500);
    }
  }
};
