/* =========================================================================
 *  КОНТРОЛЛЕР И ПРЕДСТАВЛЕНИЕ (слой UI)
 *  Слой UI общается с доменной логикой только через Facade, Command,
 *  Builder и подписки Observer, поэтому слои разделены (Layered / MVC).
 * ========================================================================= */

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const config = AppConfig.getInstance();       // Singleton
const bus = new EventBus();                   // Observer
const facade = new NotificationFacade(bus);   // Facade
const cmdHistory = new CommandHistory(bus);      // Command
const templates = new TemplateRegistry();     // Prototype
DEFAULT_TEMPLATES.forEach(([id, t]) => templates.add(id, t));

const icon = (name) => `<svg><use href="#i-${name}" /></svg>`;
const CHANNEL_NAMES = { email: 'Email', sms: 'SMS', push: 'Push', telegram: 'Telegram' };
const chIcon = (c) => `<i title="${CHANNEL_NAMES[c] || c}">${icon(c)}</i>`;
const LABEL_TO_STATE = { 'Черновик': 'draft', 'В очереди': 'queued', 'Доставлено': 'delivered', 'Ошибка': 'failed', 'Отклонено': 'rejected', 'Отозвано': 'recalled' };

/* ---------------- Модель журнала (хранится в localStorage) ---------------- */
const store = {
  records: JSON.parse(localStorage.getItem('nh_log') || '[]'),
  upsert(n) {
    const rec = {
      id: n.id,
      time: n.createdAt.toISOString(),
      recipient: n.recipient,
      title: n.title,
      channels: n.channels,
      priority: n.priority,
      state: n.lifecycle.state.name,
      stateLabel: n.lifecycle.state.label,
      transitions: n.lifecycle.history,
      reason: n.lifecycle.reason,
      results: n.results,
    };
    const i = this.records.findIndex((r) => r.id === n.id);
    if (i >= 0) this.records[i] = rec; else this.records.unshift(rec);
    this.records = this.records.slice(0, 200);
    localStorage.setItem('nh_log', JSON.stringify(this.records));
  },
  clear() { this.records = []; localStorage.removeItem('nh_log'); },
};

/* ---------------- Подписчики (Observer) ---------------- */
// 1) журнал
['notification:rejected', 'notification:processed', 'notification:cancelled']
  .forEach((e) => bus.subscribe(e, ({ notification }) => { store.upsert(notification); renderLog(); renderStats(); }));

// 2) лента событий
bus.subscribe('*', ({ event, notification, error }) => {
  const li = document.createElement('li');
  const t = new Date().toLocaleTimeString('ru-RU');
  const kind = event.split(':')[1] || '';
  const cls = event.startsWith('history') ? 'e-history' : 'e-' + kind;
  li.innerHTML = `<time>${t}</time><span class="ev ${cls}">${esc(event)}</span><span>${notification ? esc(notification.id) : ''}${error ? ' — ' + esc(error) : ''}</span>`;
  $('#event-feed').prepend(li);
  while ($('#event-feed').children.length > 30) $('#event-feed').lastChild.remove();
});

// 3) всплывающие уведомления
bus.subscribe('notification:processed', ({ notification: n }) => {
  const ok = n.lifecycle.state.name === 'delivered';
  toast(ok ? `Доставлено: «${n.title}»` : `Не доставлено: ${n.lifecycle.reason}`, ok ? 'ok' : 'err');
});
bus.subscribe('notification:rejected', ({ error }) => toast(error, 'err'));
bus.subscribe('notification:cancelled', ({ notification: n }) => toast(`Отозвано: «${n.title}»`, 'warn'));

// 4) счётчик истории команд
bus.subscribe('history:changed', ({ size }) => { $('#undo-count').textContent = size; });

/* ---------------- Вкладки ---------------- */
function openTab(btn) {
  const tab = btn.dataset.tab;
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
  $('#page-title').textContent = btn.dataset.title;
  $('#crumb').textContent = btn.dataset.title;
  $('#page-desc').textContent = btn.dataset.desc;
}
$('#tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (btn) openTab(btn);
});
// горячие клавиши 1–6
document.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
  const btn = document.querySelectorAll('#tabs [data-tab]')[+e.key - 1];
  if (btn) openTab(btn);
});

/* ---------------- Форма отправки ---------------- */
function readForm() {
  return {
    recipient: $('#f-recipient').value,
    title: $('#f-title').value,
    body: $('#f-body').value,
    channels: [...document.querySelectorAll('#f-channels input:checked')].map((c) => c.value),
    priority: $('#f-priority').value,
    strategy: $('#f-strategy').value,
  };
}

function writeForm(d) {
  $('#f-recipient').value = d.recipient ?? '';
  $('#f-title').value = d.title ?? '';
  $('#f-body').value = d.body ?? '';
  document.querySelectorAll('#f-channels input').forEach((c) => { c.checked = (d.channels || []).includes(c.value); });
  if (d.priority) $('#f-priority').value = d.priority;
  if (d.strategy) $('#f-strategy').value = d.strategy;
  updateCount();
  if (typeof syncComposer === 'function') syncComposer(); // обновить чипы интерфейса (ui.js)
}

function updateCount() { $('#f-count').textContent = `${$('#f-body').value.length}/1000`; }
$('#f-body').addEventListener('input', updateCount);

// стратегии в выпадающий список
DeliveryStrategyFactory.entries().forEach(([key, s]) => {
  $('#f-strategy').insertAdjacentHTML('beforeend', `<option value="${key}">${esc(s.label)}</option>`);
});

// шаблоны в выпадающий список
templates.list().forEach(([id, t]) => {
  $('#f-template').insertAdjacentHTML('beforeend', `<option value="${id}">${esc(t.name)}</option>`);
});
$('#f-template').addEventListener('change', (e) => applyTemplate(e.target.value));

function applyTemplate(id) {
  if (!id) return;
  const copy = templates.get(id).fill(TEMPLATE_VARS); // Prototype: clone + fill
  writeForm({ ...readForm(), title: copy.title, body: copy.body, channels: copy.channels, priority: copy.priority });
}

$('#compose').addEventListener('submit', (e) => {
  e.preventDefault();
  const d = readForm();
  // Builder
  const notification = new NotificationBuilder()
    .to(d.recipient)
    .title(d.title)
    .body(d.body)
    .via(...d.channels)
    .priority(d.priority)
    .strategy(d.strategy)
    .build();
  // Command
  cmdHistory.run(new SendNotificationCommand(facade, notification));
  renderResult(notification);
});

$('#btn-undo').addEventListener('click', () => {
  try {
    const cmd = cmdHistory.undo();
    if (!cmd) return toast('Нечего отменять', 'warn');
    renderResult(cmd.notification);
  } catch (err) {
    toast(err.message, 'err'); // State запретил переход
  }
});

/* ---------------- Memento ---------------- */
const editor = new DraftEditor(readForm, writeForm);
const caretaker = new DraftCaretaker(5);
$('#btn-save-draft').addEventListener('click', () => {
  caretaker.push(editor.save());
  $('#draft-count').textContent = caretaker.size;
  toast('Черновик сохранён', 'ok');
});
$('#btn-restore-draft').addEventListener('click', () => {
  const m = caretaker.pop();
  if (!m) return toast('Нет сохранённых черновиков', 'warn');
  editor.restore(m);
  $('#draft-count').textContent = caretaker.size;
  toast(`Восстановлен черновик от ${m.savedAt.toLocaleTimeString('ru-RU')}`, 'ok');
});

/* ---------------- Отрисовка ---------------- */
function stateBadge(name, label) { return `<span class="pill s-${name}">${esc(label)}</span>`; }

function stepper(history) {
  return `<div class="stepper">${history.map((l, i) =>
    `${i ? '<span class="step-line"></span>' : ''}<span class="step ${i === history.length - 1 ? 'last' : ''}" style="--sc:var(--st-${LABEL_TO_STATE[l] || 'draft'})"><i></i>${esc(l)}</span>`).join('')}</div>`;
}

function renderResult(n) {
  const st = n.lifecycle.state;
  const key = (name) => Object.keys(CHANNEL_NAMES).find((k) => CHANNEL_NAMES[k] === name) || 'send';
  const rows = (n.results || []).map((r) => `
      <li class="${r.ok ? 'ok' : 'err'}">
        <span class="ic">${icon(key(r.channel))}</span>
        <div class="body"><b>${esc(r.channel)}</b> <span class="muted">· ${r.ok ? 'доставлено' : 'ошибка'}</span>
          <div>${esc(r.details || '')}</div></div>
        ${r.attempt ? `<span class="att">попытка ${r.attempt}</span>` : ''}
      </li>`).join('');
  $('#result').classList.remove('empty');
  $('#result').innerHTML = `
    <div class="res-top"><span class="res-id">${esc(n.id)}</span>${stateBadge(st.name, st.label)}</div>
    ${stepper(n.lifecycle.history)}
    ${n.lifecycle.reason ? `<p class="err-text">${esc(n.lifecycle.reason)}</p>` : ''}
    <ul class="results">${rows}</ul>
    <div class="res-meta"><span>Стратегия: <b>${esc(DeliveryStrategyFactory.get(n.strategy).label)}</b></span>
      <span>Получатель: <b>${esc(n.recipient || '—')}</b></span></div>`;
}

function renderLog() {
  const f = $('#log-filter').value;
  const q = ($('#log-search')?.value || '').trim().toLowerCase();
  const rows = store.records.filter((r) => (!f || r.state === f) &&
    (!q || (r.recipient + ' ' + r.title + ' ' + r.id).toLowerCase().includes(q)));
  $('#log-empty').style.display = rows.length ? 'none' : 'block';
  $('#log-body').innerHTML = rows.map((r) => `
    <tr>
      <td class="mono">${esc(r.id)}</td>
      <td class="mono">${new Date(r.time).toLocaleTimeString('ru-RU')}</td>
      <td>${esc(r.recipient)}</td>
      <td>${esc(r.title)}</td>
      <td><div class="ch-icons">${r.channels.map(chIcon).join('')}</div></td>
      <td>${stateBadge(r.state, r.stateLabel)}</td>
      <td><div class="trail" title="${r.transitions.map(esc).join(' → ')}">${r.transitions.map((l, i) =>
        `${i ? '<span class="ln"></span>' : ''}<i style="--sc:var(--st-${LABEL_TO_STATE[l]})"></i>`).join('')}</div></td>
    </tr>`).join('');
}
$('#log-filter').addEventListener('change', renderLog);
$('#log-search').addEventListener('input', renderLog);

function renderStats() {
  const count = (s) => store.records.filter((r) => r.state === s).length;
  const sent = store.records.flatMap((r) => r.results || []).filter((x) => x.ok);
  const cost = sent.reduce((a, x) => a + (x.cost || 0), 0);
  const items = [
    ['Всего', store.records.length, '#7b52d1'],
    ['Доставлено', count('delivered'), '#1f9d63'],
    ['Ошибки', count('failed'), '#e0434f'],
    ['Отклонено', count('rejected'), '#e39b16'],
    ['Отозвано', count('recalled'), '#a68ae6'],
    ['Расходы, ₸', cost, '#2f7be5'],
  ];
  $('#stats').innerHTML = items.map(([k, v, c]) =>
    `<div class="stat" style="--sc:${c}"><span><i></i>${k}</span><b>${v}</b></div>`).join('');
}

function renderTemplates() {
  const prio = { low: 'низкий', normal: 'обычный', high: 'срочный' };
  $('#tpl-list').innerHTML = templates.list().map(([id, t]) => `
    <div class="tpl">
      <div class="tpl-top"><h3>${esc(t.name)}</h3><span class="prio ${t.priority}">${prio[t.priority]}</span></div>
      <div class="preview"><b>${esc(t.title)}</b><p>${esc(t.body)}</p></div>
      <div class="tpl-foot">
        <div class="ch-icons">${t.channels.map(chIcon).join('')}</div>
        <button class="btn" data-tpl="${id}">Использовать</button>
      </div>
    </div>`).join('');
}
$('#tpl-list').addEventListener('click', (e) => {
  const id = e.target.closest('[data-tpl]')?.dataset.tpl;
  if (!id) return;
  $('#f-template').value = id;
  applyTemplate(id);
  openTab(document.querySelector('[data-tab="send"]'));
});

function renderPatterns() {
  const groups = [['Порождающий', 'Порождающие'], ['Структурный', 'Структурные'], ['Поведенческий', 'Поведенческие']];
  $('#pattern-list').innerHTML = groups.map(([g, title], gi) => `
    <h3 class="group g-${gi}">${title}</h3>
    <div class="pattern-grid">
      ${PATTERNS.filter((p) => p.group === g).map((p) => `
        <article class="pattern g-${gi}">
          <div class="pattern-top"><span class="pattern-ic">${esc(p.name[0])}</span><h4>${esc(p.name)}</h4></div>
          <code>${esc(p.cls)}</code>
          <p>${esc(p.why)}</p>
          <span class="file">js/patterns/${esc(p.file)}</span>
        </article>`).join('')}
    </div>`).join('');
}

/* ---------------- Настройки ---------------- */
function loadSettings() {
  $('#s-sender').value = config.get('senderName');
  $('#s-limit').value = config.get('rateLimitPerMinute');
  $('#s-fail').value = Math.round(config.get('failureRate') * 100);
  $('#s-quiet').checked = config.get('quietHours');
}
$('#s-save').addEventListener('click', () => {
  config.set('senderName', $('#s-sender').value || 'NotifyHub');
  config.set('rateLimitPerMinute', Math.max(1, +$('#s-limit').value || 5));
  config.set('failureRate', Math.min(100, Math.max(0, +$('#s-fail').value)) / 100);
  config.set('quietHours', $('#s-quiet').checked);
  loadSettings();
  toast('Настройки сохранены — AppConfig един для всех модулей', 'ok');
});
$('#s-clear').addEventListener('click', () => { store.clear(); renderLog(); renderStats(); toast('Журнал очищен', 'warn'); });

/* ---------------- Тосты ---------------- */
function toast(text, type = 'ok') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = text;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 3500);
}

/* ---------------- Демо-режим: index.html?demo&tab=log ---------------- */
function runDemo() {
  const rate = config.get('failureRate');
  const send = (tpl, to, ch, strategy, fail = 0, title) => {
    config.set('failureRate', fail);
    const t = templates.get(tpl).fill(TEMPLATE_VARS);
    const n = new NotificationBuilder().to(to).title(title || t.title).body(t.body)
      .via(...ch).priority(t.priority).strategy(strategy).build();
    cmdHistory.run(new SendNotificationCommand(facade, n));
    return n;
  };
  send('news', 'aidar@mail.kz', ['email', 'push', 'telegram'], 'all');
  send('code', '+77011234567', ['sms'], 'all');
  send('news', 'aidar@mail.kz', ['email'], 'all', 0, 'Выигрыш в казино!');
  send('alert', '+77017654321', ['email', 'sms', 'push'], 'failover');
  cmdHistory.undo();
  send('order', 'dana@mail.kz', ['email'], 'all', 1);
  const last = send('order', '+77015550011', ['email', 'sms', 'push'], 'failover');
  config.set('failureRate', rate);
  renderResult(last);
  $('#f-template').value = 'order';
  applyTemplate('order');
  $('#f-recipient').value = '+77015550011';
  $('#toasts').innerHTML = '';
}

/* ---------------- Старт ---------------- */
$('#f-recipient').value = 'student@iitu.edu.kz';
const params = new URLSearchParams(location.search);
if (params.has('demo')) { document.body.classList.add('no-anim'); store.clear(); runDemo(); }
renderLog();
renderStats();
renderTemplates();
renderPatterns();
loadSettings();
if (params.get('tab')) { const b = document.querySelector(`[data-tab="${params.get('tab')}"]`); if (b) openTab(b); }
