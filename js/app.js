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

const CHANNEL_ICONS = { email: '✉️', sms: '💬', push: '🔔', telegram: '✈️' };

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
  li.innerHTML = `<time>${t}</time> <code>${esc(event)}</code> ${notification ? esc(notification.id) : ''} ${error ? '— ' + esc(error) : ''}`;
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
$('#tabs').addEventListener('click', (e) => {
  const tab = e.target.dataset.tab;
  if (!tab) return;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b === e.target));
  document.querySelectorAll('.tab').forEach((s) => s.classList.toggle('active', s.id === 'tab-' + tab));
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
function stateBadge(name, label) { return `<span class="badge s-${name}">${esc(label)}</span>`; }

function renderResult(n) {
  const st = n.lifecycle.state;
  const rows = (n.results || []).map((r) => `
      <li class="${r.ok ? 'ok' : 'err'}">
        <b>${esc(r.channel)}</b> — ${r.ok ? 'доставлено' : 'ошибка'}
        ${r.attempt ? `<span class="muted">(попытка ${r.attempt})</span>` : ''}
        <div class="muted small">${esc(r.details || '')}</div>
      </li>`).join('');
  $('#result').classList.remove('empty');
  $('#result').innerHTML = `
    <div class="row-between"><code>${esc(n.id)}</code>${stateBadge(st.name, st.label)}</div>
    <p class="muted small">Переходы состояний: ${n.lifecycle.history.map(esc).join(' → ')}</p>
    ${n.lifecycle.reason ? `<p class="err-text">${esc(n.lifecycle.reason)}</p>` : ''}
    <p class="small">Стратегия: <b>${esc(DeliveryStrategyFactory.get(n.strategy).label)}</b></p>
    <ul class="results">${rows}</ul>`;
}

function renderLog() {
  const f = $('#log-filter').value;
  const rows = store.records.filter((r) => !f || r.state === f);
  $('#log-empty').style.display = rows.length ? 'none' : 'block';
  $('#log-body').innerHTML = rows.map((r) => `
    <tr>
      <td><code>${esc(r.id)}</code></td>
      <td>${new Date(r.time).toLocaleString('ru-RU')}</td>
      <td>${esc(r.recipient)}</td>
      <td>${esc(r.title)}</td>
      <td>${r.channels.map((c) => CHANNEL_ICONS[c] || c).join(' ')}</td>
      <td>${stateBadge(r.state, r.stateLabel)}</td>
      <td class="small muted">${r.transitions.map(esc).join(' → ')}</td>
    </tr>`).join('');
}
$('#log-filter').addEventListener('change', renderLog);

function renderStats() {
  const count = (s) => store.records.filter((r) => r.state === s).length;
  const sent = store.records.flatMap((r) => r.results || []).filter((x) => x.ok);
  const cost = sent.reduce((a, x) => a + (x.cost || 0), 0);
  const items = [
    ['Всего', store.records.length],
    ['Доставлено', count('delivered')],
    ['Ошибки', count('failed')],
    ['Отклонено', count('rejected')],
    ['Отозвано', count('recalled')],
    ['Расходы, ₸', cost],
  ];
  $('#stats').innerHTML = items.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
}

function renderTemplates() {
  $('#tpl-list').innerHTML = templates.list().map(([id, t]) => `
    <div class="tpl">
      <h3>${esc(t.name)}</h3>
      <p><b>${esc(t.title)}</b></p>
      <p class="muted">${esc(t.body)}</p>
      <p>${t.channels.map((c) => CHANNEL_ICONS[c]).join(' ')} · приоритет: ${esc(t.priority)}</p>
      <button data-tpl="${id}">Использовать</button>
    </div>`).join('');
}
$('#tpl-list').addEventListener('click', (e) => {
  const id = e.target.dataset.tpl;
  if (!id) return;
  $('#f-template').value = id;
  applyTemplate(id);
  document.querySelector('[data-tab="send"]').click();
});

function renderPatterns() {
  const groups = ['Порождающий', 'Структурный', 'Поведенческий'];
  $('#pattern-list').innerHTML = groups.map((g) => `
    <h3 class="group g-${groups.indexOf(g)}">${g === 'Порождающий' ? 'Порождающие' : g === 'Структурный' ? 'Структурные' : 'Поведенческие'}</h3>
    <div class="pattern-grid">
      ${PATTERNS.filter((p) => p.group === g).map((p) => `
        <article class="pattern g-${groups.indexOf(g)}">
          <h4>${esc(p.name)}</h4>
          <code>${esc(p.cls)}</code>
          <p>${esc(p.why)}</p>
          <span class="muted small">js/patterns/${esc(p.file)}</span>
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
  $('#s-msg').textContent = 'Сохранено. Все модули видят новые значения, потому что AppConfig — Singleton.';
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
if (params.get('tab')) document.querySelector(`[data-tab="${params.get('tab')}"]`)?.click();
