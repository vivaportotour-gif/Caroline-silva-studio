const $ = (selector) => document.querySelector(selector);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = (n) => new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'}).format(n);
const dateText = (day) => day.split('-').reverse().join('/');
const duration = (n) => n < 60 ? n + ' min' : Math.floor(n / 60) + 'h' + (n % 60 ? String(n % 60).padStart(2, '0') : '');
const monthText = (month) => new Intl.DateTimeFormat('pt-BR', {month:'long', year:'numeric', timeZone:'UTC'}).format(new Date(month + '-15T12:00:00Z'));
const clock = (min) => String(Math.floor(min / 60)).padStart(2,'0') + ':' + String(min % 60).padStart(2,'0');
const wa = (phone, message = '') => 'https://wa.me/' + (phone.length <= 11 ? '55' + phone : phone) + (message ? '?text=' + encodeURIComponent(message) : '');
const group = (items) => Object.entries(Object.groupBy(items, (item) => item.group));
const empty = (message) => '<p class="muted">' + esc(message) + '</p>';
const status = {confirmed:'Confirmado', pending:'Aguardando sinal', completed:'Concluído', cancelled:'Cancelado'};
let publicData, adminData, draft, step, activeTab = 'Agenda', selectedMonth, toastTimer;
const dialog = $('#booking');
const flow = $('#flow');
async function api(path, data) {
  const result = await fetch('/api/' + path, data ? {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data)} : {});
  const body = await result.json();
  if (!result.ok) throw Object.assign(new Error(body.error), {status:result.status});
  return body;
}
function toast(message) {
  $('#toast').textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 4500);
}
function option(name, value, action, selected = false) {
  return '<button type="button" class="option" data-' + action + '="' + esc(value) + '"' + (selected ? ' aria-current="true"' : '') + '>' + name + '</button>';
}
function drawPublic() {
  const { services, schedule, config } = publicData;
  $('#demo').hidden = config.live;
  $('#services').innerHTML = group(services).map(([name, items]) => '<article class="card"><h3>' + esc(name) + '</h3>' +
    items.map((s) => '<button class="catalog-row" data-book="' + esc(s.id) + '"><span><strong>' + esc(s.name) + '</strong><small>' + duration(s.duration) + '</small></span><b>' + brl(s.price) + '</b></button>').join('') + '</article>').join('') || empty('O studio está atualizando o catálogo.');
  $('#hours').innerHTML = schedule.filter((d) => d.open).map((d) => '<p><strong>' + d.day + '</strong> · ' + d.start + ' às ' + d.end +
    (d.breakStart ? ' · intervalo de ' + d.breakStart + ' às ' + d.breakEnd : '') + '</p>').join('') || empty('Horários em atualização.');
  if (!config.live) $('#hours').insertAdjacentHTML('beforeend', '<p class="note">Horários de exemplo.</p>');
  if (config.fee) $('#hours').insertAdjacentHTML('beforeend', '<p>Sinal para reservar: <strong>' + config.fee + '% via Pix</strong>.</p>');
  const contacts = [
    config.address && '<p><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&amp;query=' + encodeURIComponent(config.address) + '">' + esc(config.address) + '</a></p>',
    config.phone && '<p><a target="_blank" rel="noopener" href="' + wa(config.phone) + '">Falar no WhatsApp</a></p>',
    config.instagram && '<p><a target="_blank" rel="noopener" href="https://www.instagram.com/' + config.instagram + '/">@' + config.instagram + '</a></p>',
  ].filter(Boolean);
  $('#location').hidden = !contacts.length;
  $('#contacts').innerHTML = contacts.join('');
}
async function begin(id) {
  try {
    publicData = await api('public');
    drawPublic();
    draft = { service: publicData.services.find((item) => item.id === id), demo: !publicData.config.live };
    dialog.showModal();
    await show(draft.service ? 1 : 0);
  } catch (error) { toast(error.message); }
}
async function show(next) {
  step = next;
  const headings = ['Escolha o serviço','Escolha o mês','Escolha o dia','Escolha o horário','Seus dados','Revise a reserva'];
  $('#step').textContent = next < 6 ? 'Etapa ' + (next + 1) + ' de 6' : 'Reserva registrada';
  $('#back').disabled = next === 0 || next === 6;
  flow.innerHTML = '<h2>' + (headings[next] ?? 'Tudo certo!') + '</h2>';
  const context = draft.service && next > 0 && next < 6 ? '<p class="note">' + esc(draft.service.name) + ' · ' + brl(draft.service.price) + (draft.date && next > 2 ? ' · ' + dateText(draft.date) : '') + '</p>' : '';
  flow.insertAdjacentHTML('beforeend', context);
  const loading = (value) => flow.insertAdjacentHTML('beforeend', value);
  try {
    if (next === 0) {
      loading(group(publicData.services).map(([name, items]) => '<h3>' + esc(name) + '</h3>' + items.map((s) => option('<span>' + esc(s.name) + '<br><small>' + duration(s.duration) + '</small></span><b>' + brl(s.price) + '</b>', s.id, 'service')).join('')).join('') || empty('Nenhum serviço disponível.'));
    } else if (next === 1) {
      const [year, month] = publicData.now.split('-').map(Number);
      loading(Array.from({length:3}, (_, i) => new Date(Date.UTC(year, month - 1 + i, 1)).toISOString().slice(0,7))
        .map((m) => option(esc(monthText(m)), m, 'month')).join(''));
    } else if (next === 2) {
      const month = draft.month, service = draft.service.id;
      loading('<p class="message" data-loading>Consultando dias…</p>');
      const { days } = await api('slots?' + new URLSearchParams({month, service}));
      if (step !== next || draft.month !== month || draft.service.id !== service) return;
      flow.querySelector('[data-loading]').remove();
      const offset = new Date(month + '-01T12:00:00Z').getUTCDay();
      const [y,m] = month.split('-').map(Number);
      const count = new Date(Date.UTC(y,m,0)).getUTCDate();
      loading('<p class="note">' + esc(monthText(month)) + '</p><div class="daygrid">' +
        ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'].map((d) => '<span>' + d + '</span>').join('') +
        '<span></span>'.repeat(offset) + Array.from({length:count}, (_, i) => '<button type="button" class="day" data-date="' + month + '-' + String(i+1).padStart(2,'0') + '"' + (days.includes(i+1) ? '' : ' disabled') + '>' + (i+1) + '</button>').join('') + '</div>' + (days.length ? '' : empty('Nenhum dia disponível neste mês.')));
    } else if (next === 3) {
      const date = draft.date, service = draft.service.id;
      loading('<p class="message" data-loading>Consultando horários…</p>');
      const data = await api('slots?' + new URLSearchParams({date, service}));
      if (step !== next || draft.date !== date || draft.service.id !== service) return;
      flow.querySelector('[data-loading]').remove();
      loading(data.slots.length ? '<div class="slots">' + data.slots.map((t) => '<button type="button" class="day" data-time="' + t + '">' + t + '</button>').join('') + '</div>' : empty('Nenhum horário disponível neste dia.'));
    } else if (next === 4) {
      loading('<form id="client-step">' + (draft.demo ? '<p class="notice">Use um nome e um WhatsApp fictícios para o teste.</p>' : '') +
        field('Nome completo','name','text',draft.name,'required minlength="2" maxlength="100" autocomplete="name"') +
        field('WhatsApp com DDD','phone','tel',draft.phone,'required maxlength="23" autocomplete="tel"') +
        '<button class="button">Continuar</button></form>');
    } else if (next === 5) {
      const fee = Math.round(draft.service.price * publicData.config.fee) / 100;
      loading('<div class="summary">' + dateText(draft.date) + ' às <b>' + draft.time + '</b><br>' + esc(draft.name) + '<br>' + esc(draft.phone) +
       (fee ? '<br>Sinal via Pix: <b>' + brl(fee) + '</b>. O studio confirma após verificar o pagamento.' : '') +
       '</div><div class="stack"><button type="button" class="button" data-confirm>' + (draft.demo ? 'Confirmar reserva de teste' : 'Confirmar reserva') + '</button><p class="message" id="book-error" role="status"></p></div>');
    } else {
      const b = draft.result;
      flow.querySelector('h2').textContent = b.demo ? 'Reserva de teste registrada' : b.status === 'pending' ? 'Reserva aguardando sinal' : 'Agendamento confirmado';
      loading('<div class="summary"><b>' + esc(b.service) + '</b><br>' + dateText(b.date) + ' às ' + b.time + '<br>Código ' + b.id + '</div>');
      if (!b.demo && b.fee && b.pix) loading('<p class="note">Chave Pix: <b>' + esc(b.pix) + '</b> · ' + brl(b.fee) + '</p>');
      if (!b.demo && publicData.config.phone) loading('<a class="button" target="_blank" rel="noopener" href="' + wa(publicData.config.phone, 'Olá, Caroline! Meu agendamento de ' + b.service + ' é para ' + dateText(b.date) + ' às ' + b.time + '. Código ' + b.id + '.') + '">' + (b.fee ? 'Enviar comprovante no WhatsApp' : 'Falar no WhatsApp') + '</a>');
    }
  } catch (error) {
    if (step === next) {
      flow.querySelector('[data-loading]')?.remove();
      loading('<p class="message">' + esc(error.message) + '</p>');
    }
  }
  flow.closest('dialog').scrollTop = 0;
}
function field(label, name, type='text', value='', attrs='') {
  return '<label>' + label + '<input type="' + type + '" name="' + name + '" value="' + esc(value) + '" ' + attrs + '></label>';
}
function check(label, name, checked) {
  return '<label class="check"><input type="checkbox" name="' + name + '"' + (checked ? ' checked' : '') + '>' + label + '</label>';
}
function save(label='Salvar') { return '<button class="button" type="submit">' + label + '</button>'; }
function buttons(b, allowActions) {
  const contact = !b.demo ? '<a target="_blank" rel="noopener" href="' + wa(b.phone,'Olá, ' + b.name + '! Passando para lembrar do seu horário de ' + b.service + ' no Studio Caroline Silva, dia ' + dateText(b.date) + ' às ' + b.time + '. Até lá!') + '">Lembrete no WhatsApp</a>' : '';
  const button = (target, label) => '<button data-status="' + target + '" data-id="' + b.id + '">' + label + '</button>';
  return '<div class="actions">' + contact + (allowActions ? (b.status === 'pending' ? button('confirmed','Confirmar sinal') : button('completed','Marcar concluído')) + button('cancelled','Cancelar') : '') + '</div>';
}
function drawAdmin() {
  const data = adminData;
  const tabs = ['Agenda','Serviços','Horários','Clientes','Financeiro','Configurações'];
  let content = '';
  if (activeTab === 'Agenda') {
    const booked = data.bookings.filter((b) => b.date.startsWith(selectedMonth) && b.status !== 'cancelled').sort((a,b) => (a.date + a.time).localeCompare(b.date + b.time));
    content = '<div class="admin-grid"><section class="panel"><div class="headingrow"><h2>Agendamentos</h2>' + field('Mês','viewMonth','month',selectedMonth) + '</div>' +
      (booked.map((b) => '<article class="entry"><strong>' + dateText(b.date) + ' · ' + b.time + ' · ' + esc(b.name) + '</strong><p>' + esc(b.service) + ' · ' + brl(b.price) + '</p><small>' + status[b.status] + (b.demo ? ' · Teste' : ' · ' + esc(b.phone)) + '</small>' + buttons(b, ['pending','confirmed'].includes(b.status)) + '</article>').join('') || empty('Nenhum agendamento neste mês.')) +
      '</section><section class="panel"><h2>Novo agendamento</h2><form data-action="book"><label>Serviço<select name="service" required><option value="">Escolha</option>' +
      data.services.filter((s) => s.active).map((s) => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('') +
      '</select></label>' + field('Dia','date','date','','required') + '<label>Horário<select name="time" required><option value="">Escolha o dia e o serviço</option></select></label>' +
      field('Nome','name','text','','required') + field('WhatsApp','phone','tel','','required') + save('Registrar agendamento') + '</form></section></div>';
  } else if (activeTab === 'Serviços') {
    const form = (s = {}) => '<form data-action="service" data-id="' + esc(s.id) + '">' + field('Nome','name','text',s.name,'required maxlength="100"') +
      field('Categoria','group','text',s.group,'required maxlength="50"') + '<div class="fields">' + field('Duração em minutos','duration','number',s.duration,'required min="15" max="720"') +
      field('Valor (R$)','price','number',s.price,'required min="0" step="0.01"') + '</div>' + check('Disponível para agendar','active',s.active ?? true) + save() + '</form>';
    content = '<div class="admin-grid"><section class="panel"><h2>Catálogo de serviços</h2>' + data.services.map((s) => '<details class="entry"><summary>' + esc(s.name) + ' · ' + brl(s.price) + (s.active ? '' : ' · Inativo') + '</summary>' + form(s) + '</details>').join('') +
      '</section><section class="panel"><h2>Adicionar serviço</h2>' + form() + '</section></div>';
  } else if (activeTab === 'Horários') {
    content = '<div class="admin-grid"><section class="panel"><h2>Atendimento semanal</h2><form data-action="schedule">' +
      data.schedule.map((d,i) => '<div class="week-row">' + check(d.day,'open' + i,d.open) + field('Abre','start'+i,'time',d.start,'required') +
      field('Fecha','end'+i,'time',d.end,'required') + field('Início da pausa','breakStart'+i,'time',d.breakStart) + field('Fim da pausa','breakEnd'+i,'time',d.breakEnd) + '</div>').join('') + save('Salvar horários') +
      '</form></section><section class="panel"><h2>Bloquear horário</h2><form data-action="block">' + field('Data','date','date','','required') +
      '<div class="fields">' + field('De','start','time','00:00','required') + field('Até','end','time','23:59','required') + '</div>' + field('Motivo','reason') + save('Adicionar bloqueio') +
      '</form>' + data.blocks.map((b) => '<div class="entry"><strong>' + dateText(b.date) + ' · ' + clock(b.start) + ' às ' + clock(b.end) + '</strong><small>' + esc(b.reason) + '</small><div class="actions"><button data-unblock="' + b.id + '">Remover bloqueio</button></div></div>').join('') + '</section></div>';
  } else if (activeTab === 'Clientes') {
    const form = (c = {}) => '<form data-action="client" data-id="' + esc(c.id) + '">' + field('Nome','name','text',c.name,'required') + field('WhatsApp','phone','tel',c.phone,'required') +
      field('Data de aniversário','birthday','date',c.birthday) + save() + '</form>';
    content = '<div class="admin-grid"><section class="panel"><h2>Clientes cadastradas</h2>' + (data.clients.map((c) =>
      '<details class="entry"><summary>' + esc(c.name) + ' · ' + esc(c.phone) + '</summary>' + form(c) + '<div class="actions"><a target="_blank" rel="noopener" href="' +
      wa(c.phone,'Feliz aniversário, ' + c.name + '! Que seu dia seja muito especial. Um carinho do Studio Caroline Silva!') + '">Mensagem de aniversário</a></div></details>').join('') ||
      empty('Nenhuma cliente cadastrada. Agendamentos reais adicionam a cliente pelo WhatsApp.')) + '</section><section class="panel"><h2>Cadastrar cliente</h2>' + form() + '</section></div>';
  } else if (activeTab === 'Financeiro') {
    const income = data.bookings.filter((b) => b.date.startsWith(selectedMonth) && b.status === 'completed' && !b.demo).reduce((total,b) => total + b.price, 0);
    const items = data.expenses.filter((item) => item.date.startsWith(selectedMonth));
    const expenses = items.reduce((total,item) => total + item.amount, 0);
    content = '<div class="admin-grid"><section class="panel"><div class="headingrow"><h2>Resumo mensal</h2>' + field('Mês','viewMonth','month',selectedMonth) + '</div><div class="metrics">' +
      [['Serviços concluídos',income],['Despesas',expenses],['Saldo',income-expenses]].map(([label,value]) => '<div class="summary">' + label + '<b>' + brl(value) + '</b></div>').join('') +
      '</div>' + (items.map((i) => '<div class="entry"><strong>' + esc(i.name) + '</strong><small>' + dateText(i.date) + ' · ' + brl(i.amount) + '</small></div>').join('') || empty('Nenhuma despesa neste mês.')) +
      '</section><section class="panel"><h2>Registrar despesa</h2><form data-action="expense">' + field('Descrição','name','text','','required') + field('Data','date','date','','required') +
      field('Valor (R$)','amount','number','','required min="0" step="0.01"') + save('Adicionar despesa') + '</form></section></div>';
  } else {
    const config = data.config;
    content = '<section class="panel"><h2>Dados do studio</h2><form data-action="config"><div class="fields">' + field('WhatsApp com 55 e DDD','phone','tel',config.phone) +
      field('Perfil no Instagram','instagram','text',config.instagram) + field('Endereço completo','address','text',config.address) +
      field('Sinal para reserva (%)','fee','number',config.fee,'min="0" max="100" step="0.01" required') + '</div>' + field('Chave Pix do studio','pix','text',config.pix) +
      check('Ativar agendamentos reais','live',config.live) + '<p class="muted">Revise o catálogo e os horários antes de ativar. A ativação limpa as reservas de teste e o acesso ao site segue a configuração de compartilhamento.</p>' +
      save('Salvar configurações') + '</form></section>';
  }
  $('#manage').innerHTML = (data.config.live ? '' : '<p class="notice">Modo demonstração · Os valores e horários de exemplo podem ser editados.</p>') +
    '<nav class="tabs" aria-label="Seções do painel">' + tabs.map((t) => '<button type="button" data-tab="' + t + '"' + (t === activeTab ? ' class="active" aria-current="page"' : '') + '>' + t + '</button>').join('') + '</nav>' + content;
}
async function reloadAdmin() {
  try { adminData = await api('admin'); drawAdmin(); }
  catch (error) {
    $('#manage').innerHTML = '<section class="panel"><p class="note">' + esc(error.message) + '</p>' +
      (error.status === 401 ? '<a class="button" href="/signin-with-chatgpt?return_to=%2Fadmin" target="_top">Entrar com ChatGPT</a>' : '') + '</section>';
  }
}
async function persist(data) {
  await api('admin',data);
  await reloadAdmin();
  toast('Alteração salva.');
}
document.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const d = button.dataset;
  if ('book' in d) return begin(d.book);
  if (button.id === 'close') return dialog.close();
  if (button.id === 'back') return show(step-1);
  if (d.service) { draft.service = publicData.services.find((s) => s.id === d.service); return show(1); }
  if (d.month) { draft.month = d.month; return show(2); }
  if (d.date) { draft.date = d.date; return show(3); }
  if (d.time) { draft.time = d.time; return show(4); }
  if ('confirm' in d) {
    button.disabled = true;
    try {
      draft.result = await api('book',{...draft, service:draft.service.id});
      await show(6);
    } catch (error) {
      if (error.status === 409) { await show(3); toast(error.message); }
      else { $('#book-error').textContent = error.message; button.disabled = false; }
    }
  }
  if (d.tab) { activeTab = d.tab; return drawAdmin(); }
  if (d.status || d.unblock) {
    if (d.status === 'cancelled' && !window.confirm('Cancelar esta reserva e liberar o horário?')) return;
    button.disabled = true;
    try { await persist(d.status ? {action:'status',id:d.id,status:d.status} : {action:'unblock',id:d.unblock}); }
    catch (error) { toast(error.message); button.disabled = false; }
  }
});
document.addEventListener('submit', async (event) => {
  const form = event.target;
  event.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  if (form.id === 'client-step') {
    draft.name = values.name;
    draft.phone = values.phone;
    return show(5);
  }
  if (!form.dataset.action) return;
  const button = event.submitter;
  if (button) button.disabled = true;
  const input = {...values,action:form.dataset.action,id:form.dataset.id};
  if (input.action === 'service') input.active = form.elements.active.checked;
  if (input.action === 'config') input.live = form.elements.live.checked;
  if (input.action === 'schedule') input.schedule = adminData.schedule.map((_,i) =>
    ({open:form.elements['open'+i].checked,start:values['start'+i],end:values['end'+i],breakStart:values['breakStart'+i],breakEnd:values['breakEnd'+i]}));
  try { await persist(input); }
  catch (error) { toast(error.message); }
  finally { if (button) button.disabled = false; }
});
document.addEventListener('change', async (event) => {
  const input = event.target;
  if (input.name === 'viewMonth' && input.value) { selectedMonth = input.value; return drawAdmin(); }
  const form = input.closest('form[data-action="book"]');
  if (!form || !['date','service'].includes(input.name)) return;
  const { value: date } = form.elements.date;
  const { value: service } = form.elements.service;
  const time = form.elements.time;
  time.innerHTML = '<option value="">Escolha o dia e o serviço</option>';
  if (!date || !service) return;
  try {
    const { slots } = await api('slots?' + new URLSearchParams({date,service}));
    if (form.elements.date.value !== date || form.elements.service.value !== service) return;
    time.innerHTML = '<option value="">' + (slots.length ? 'Escolha um horário' : 'Sem horários disponíveis') + '</option>' + slots.map((t) => '<option>' + t + '</option>').join('');
  } catch (error) { toast(error.message); }
});
if (location.pathname === '/admin') {
  $('#home').hidden = true;
  $('#admin').hidden = false;
  document.querySelector('.top [data-book]').hidden = true;
  selectedMonth = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit'}).format(new Date());
  await reloadAdmin();
} else {
  try { publicData = await api('public'); drawPublic(); }
  catch (error) { $('#services').innerHTML = empty(error.message); }
}
