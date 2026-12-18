/* =========================================================================
 *  UI-КОМПОНЕНТЫ: выпадающие меню, палитра команд (Ctrl+K), фильтры журнала
 *  Работают поверх нативных полей формы, поэтому логика паттернов
 *  в app.js не меняется.
 * ========================================================================= */

const CHANNEL_META = {
  email:    { label: 'Email',    cost: '1 ₸' },
  sms:      { label: 'SMS',      cost: '15 ₸' },
  push:     { label: 'Push',     cost: '0 ₸' },
  telegram: { label: 'Telegram', cost: '0 ₸' },
};
const PRIORITY_META = {
  low:    { label: 'Низкий' },
  normal: { label: 'Обычный' },
  high:   { label: 'Срочный' },
};
const STRATEGY_DESC = {
  all: 'Отправить во все выбранные каналы',
  failover: 'По очереди, пока один канал не доставит',
  cheapest: 'Как резервирование, но от дешёвого к дорогому',
};

function prioIcon(p) {
  if (p === 'high') {
    return `<svg viewBox="0 0 16 16" class="prio-ic"><rect x="1" y="1" width="14" height="14" rx="3.5" fill="#ff7a45"/><path d="M8 4.2v4.6" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/><circle cx="8" cy="11.4" r="1.05" fill="#fff"/></svg>`;
  }
  const on = p === 'low' ? 1 : 2;
  return `<svg viewBox="0 0 16 16" class="prio-ic">${[0, 1, 2].map((i) =>
    `<rect x="${1.5 + i * 5}" y="${10 - i * 3.5}" width="3" height="${4 + i * 3.5}" rx="1" fill="${i < on ? 'currentColor' : 'rgba(255,255,255,.18)'}"/>`).join('')}</svg>`;
}

/* ---------------- Чипы составителя ---------------- */
function checkedChannels() {
  return [...document.querySelectorAll('#f-channels input:checked')].map((c) => c.value);
}

function syncComposer() {
  const tplId = $('#f-template').value;
  const tpl = tplId && templates.prototypes.get(tplId);
  $('#chip-template').textContent = tpl ? tpl.name : 'Шаблон';
  $('[data-menu="template"]').classList.toggle('set', !!tpl);

  const ch = checkedChannels();
  $('#chip-channels').innerHTML = ch.length
    ? `<span class="stack-ic">${ch.map((c) => `<i>${icon(c)}</i>`).join('')}</span>${ch.map((c) => CHANNEL_META[c].label).join(', ')}`
    : `${icon('send')}Каналы`;
  $('[data-menu="channels"]').classList.toggle('warn', !ch.length);

  const p = $('#f-priority').value;
  $('#chip-priority').innerHTML = `${prioIcon(p)}${PRIORITY_META[p].label}`;

  const s = $('#f-strategy').value;
  $('#chip-strategy').innerHTML = `${icon('route')}${esc(DeliveryStrategyFactory.get(s).label)}`;

  detectRecipient();
}

function detectRecipient() {
  const v = $('#f-recipient').value.trim();
  const el = $('#to-kind');
  let kind = '', cls = '';
  if (!v) kind = '';
  else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { kind = 'Email'; cls = 'ok'; }
  else if (/^\+?\d{10,12}$/.test(v.replace(/[\s()-]/g, ''))) { kind = 'Телефон'; cls = 'ok'; }
  else if (/^@\w{3,}$/.test(v)) { kind = 'Username'; cls = 'ok'; }
  else { kind = 'Неизвестный формат'; cls = 'bad'; }
  el.textContent = kind;
  el.className = 'to-kind ' + cls;
}
$('#f-recipient').addEventListener('input', detectRecipient);
['#f-template', '#f-priority', '#f-strategy'].forEach((s) => $(s).addEventListener('change', syncComposer));

/* ---------------- Выпадающее меню (popover) ---------------- */
const menu = {
  el: $('#menu'),
  anchor: null,
  cfg: null,
  active: 0,

  open(anchor, cfg) {
    if (this.anchor === anchor) return this.close();
    this.close();
    this.anchor = anchor; this.cfg = cfg; this.active = 0;
    anchor.classList.add('open');
    this.el.innerHTML = `
      <div class="menu-search"><input placeholder="${cfg.placeholder || 'Поиск…'}" /></div>
      <div class="menu-list"></div>`;
    this.el.hidden = false;
    this.input = this.el.querySelector('input');
    this.input.addEventListener('input', () => { this.active = 0; this.render(); });
    this.input.addEventListener('keydown', (e) => this.key(e));
    this.render();
    this.position();
    this.input.focus();
  },

  items() {
    const q = this.input.value.trim().toLowerCase();
    return this.cfg.items().filter((it) => !q || (it.label + ' ' + (it.desc || '')).toLowerCase().includes(q));
  },

  render() {
    const list = this.items();
    this.active = Math.max(0, Math.min(this.active, list.length - 1));
    this.el.querySelector('.menu-list').innerHTML = list.length ? list.map((it, i) => `
      <div class="menu-item ${i === this.active ? 'active' : ''}" data-i="${i}">
        <span class="mi-ic">${it.icon || ''}</span>
        <span class="mi-text"><span>${esc(it.label)}</span>${it.desc ? `<small>${esc(it.desc)}</small>` : ''}</span>
        ${it.meta ? `<span class="mi-meta">${esc(it.meta)}</span>` : ''}
        <span class="mi-check">${this.cfg.isSelected(it.value) ? icon('check') : ''}</span>
      </div>`).join('') : '<div class="menu-empty">Ничего не найдено</div>';
    this.el.querySelectorAll('.menu-item').forEach((row) => {
      row.addEventListener('mousemove', () => { if (this.active !== +row.dataset.i) { this.active = +row.dataset.i; this.highlight(); } });
      row.addEventListener('mousedown', (e) => { e.preventDefault(); this.choose(+row.dataset.i); });
    });
  },

  highlight() {
    this.el.querySelectorAll('.menu-item').forEach((r) => r.classList.toggle('active', +r.dataset.i === this.active));
    this.el.querySelector('.menu-item.active')?.scrollIntoView({ block: 'nearest' });
  },

  choose(i) {
    const it = this.items()[i];
    if (!it) return;
    this.cfg.onSelect(it.value);
    syncComposer();
    if (this.cfg.multi) this.render(); else this.close();
  },

  key(e) {
    const n = this.items().length;
    if (e.key === 'ArrowDown') { e.preventDefault(); this.active = (this.active + 1) % n; this.highlight(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); this.active = (this.active - 1 + n) % n; this.highlight(); }
    else if (e.key === 'Enter') { e.preventDefault(); this.choose(this.active); }
    else if (e.key === 'Escape') { e.preventDefault(); this.close(); }
  },

  position() {
    const r = this.anchor.getBoundingClientRect();
    const w = this.el.offsetWidth, h = this.el.offsetHeight;
    let left = Math.min(r.left, window.innerWidth - w - 12);
    let top = r.bottom + 6;
    if (top + h > window.innerHeight - 12) top = Math.max(12, r.top - h - 6);
    this.el.style.left = left + 'px';
    this.el.style.top = top + 'px';
  },

  close() {
    if (!this.anchor) return;
    this.anchor.classList.remove('open');
    const a = this.anchor;
    this.anchor = null; this.el.hidden = true;
    a.focus({ preventScroll: true });
  },
};

const MENUS = {
  template: {
    placeholder: 'Выбрать шаблон…',
    items: () => [{ value: '', label: 'Без шаблона', icon: icon('x') },
      ...templates.list().map(([id, t]) => ({ value: id, label: t.name, desc: t.title, icon: icon('tpl') }))],
    isSelected: (v) => $('#f-template').value === v,
    onSelect: (v) => { $('#f-template').value = v; if (v) applyTemplate(v); },
  },
  channels: {
    multi: true,
    placeholder: 'Каналы доставки…',
    items: () => Object.entries(CHANNEL_META).map(([k, m]) => ({ value: k, label: m.label, icon: icon(k), meta: m.cost })),
    isSelected: (v) => $(`#f-channels input[value="${v}"]`).checked,
    onSelect: (v) => { const c = $(`#f-channels input[value="${v}"]`); c.checked = !c.checked; },
  },
  priority: {
    placeholder: 'Приоритет…',
    items: () => ['high', 'normal', 'low'].map((k) => ({ value: k, label: PRIORITY_META[k].label, icon: prioIcon(k) })),
    isSelected: (v) => $('#f-priority').value === v,
    onSelect: (v) => { $('#f-priority').value = v; },
  },
  strategy: {
    placeholder: 'Стратегия доставки…',
    items: () => DeliveryStrategyFactory.entries().map(([k, s]) => ({ value: k, label: s.label, desc: STRATEGY_DESC[k], icon: icon('route') })),
    isSelected: (v) => $('#f-strategy').value === v,
    onSelect: (v) => { $('#f-strategy').value = v; },
  },
};

document.querySelectorAll('[data-menu]').forEach((btn) =>
  btn.addEventListener('click', () => menu.open(btn, MENUS[btn.dataset.menu])));
document.addEventListener('mousedown', (e) => {
  if (menu.anchor && !menu.el.contains(e.target) && !menu.anchor.contains(e.target)) menu.close();
});
window.addEventListener('resize', () => menu.close());
window.addEventListener('scroll', () => menu.close());

// Ctrl/Cmd + Enter — отправка
$('#compose').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#compose').requestSubmit(); }
});
// Enter в заголовке переводит фокус на текст
$('#f-title').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); $('#f-body').focus(); }
});
// авто-высота текста сообщения
$('#f-body').addEventListener('input', () => {
  const t = $('#f-body'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 320) + 'px';
});

/* ---------------- Палитра команд (Ctrl+K) ---------------- */
const palette = {
  el: $('#palette'),
  input: $('#palette-q'),
  list: $('#palette-list'),
  active: 0,

  commands() {
    const nav = [...document.querySelectorAll('#tabs [data-tab]')].map((b, i) => ({
      group: 'Навигация', label: `Перейти: ${b.querySelector("span").textContent}`, icon: (b.querySelector('svg') || { outerHTML: icon('email') }).outerHTML, kbd: String(i + 1),
      run: () => openTab(b),
    }));
    const actions = [
      { label: 'Отправить уведомление', icon: icon('send'), kbd: 'Ctrl Enter', run: () => { openTab($('[data-tab="send"]')); $('#compose').requestSubmit(); } },
      { label: 'Отменить последнюю отправку', icon: icon('undo'), run: () => $('#btn-undo').click() },
      { label: 'Сохранить черновик', icon: icon('save'), run: () => $('#btn-save-draft').click() },
      { label: 'Восстановить черновик', icon: icon('restore'), run: () => $('#btn-restore-draft').click() },
      { label: `Тихий режим: ${config.get('quietHours') ? 'выключить' : 'включить'}`, icon: icon('cog'),
        run: () => { config.set('quietHours', !config.get('quietHours')); loadSettings(); toast(`Тихий режим ${config.get('quietHours') ? 'включён' : 'выключен'}`, 'ok'); } },
      { label: 'Заполнить демо-данными', icon: icon('log'), run: () => { location.search = '?demo'; } },
    ].map((c) => ({ group: 'Действия', ...c }));
    const tpls = templates.list().map(([id, t]) => ({
      group: 'Шаблоны', label: `Использовать шаблон: ${t.name}`, icon: icon('tpl'),
      run: () => { $('#f-template').value = id; applyTemplate(id); openTab($('[data-tab="send"]')); },
    }));
    const chans = Object.entries(CHANNEL_META).map(([k, m]) => ({
      group: 'Каналы', label: `${$(`#f-channels input[value="${k}"]`).checked ? 'Убрать' : 'Добавить'} канал ${m.label}`, icon: icon(k),
      run: () => { const c = $(`#f-channels input[value="${k}"]`); c.checked = !c.checked; syncComposer(); openTab($('[data-tab="send"]')); },
    }));
    return [...actions, ...nav, ...tpls, ...chans];
  },

  filtered() {
    const q = this.input.value.trim().toLowerCase();
    return this.commands().filter((c) => !q || c.label.toLowerCase().includes(q) || c.group.toLowerCase().includes(q));
  },

  render() {
    const list = this.filtered();
    this.active = Math.max(0, Math.min(this.active, list.length - 1));
    let html = '', group = '';
    list.forEach((c, i) => {
      if (c.group !== group) { group = c.group; html += `<div class="pal-group">${group}</div>`; }
      html += `<div class="pal-item ${i === this.active ? 'active' : ''}" data-i="${i}">
        <span class="mi-ic">${c.icon}</span><span class="pal-label">${esc(c.label)}</span>
        ${c.kbd ? `<span class="pal-kbd">${c.kbd.split(' ').map((k) => `<kbd>${k}</kbd>`).join('')}</span>` : ''}</div>`;
    });
    this.list.innerHTML = html || '<div class="menu-empty">Команда не найдена</div>';
    this.list.querySelectorAll('.pal-item').forEach((row) => {
      row.addEventListener('mousemove', () => { if (this.active !== +row.dataset.i) { this.active = +row.dataset.i; this.highlight(); } });
      row.addEventListener('click', () => this.run(+row.dataset.i));
    });
  },

  highlight() {
    this.list.querySelectorAll('.pal-item').forEach((r) => r.classList.toggle('active', +r.dataset.i === this.active));
    this.list.querySelector('.pal-item.active')?.scrollIntoView({ block: 'nearest' });
  },

  run(i) {
    const c = this.filtered()[i];
    if (!c) return;
    this.close();
    c.run();
  },

  open() {
    menu.close();
    this.el.hidden = false;
    this.input.value = ''; this.active = 0;
    this.render();
    this.input.focus();
  },
  close() { this.el.hidden = true; },
  toggle() { this.el.hidden ? this.open() : this.close(); },
};

palette.input.addEventListener('input', () => { palette.active = 0; palette.render(); });
palette.input.addEventListener('keydown', (e) => {
  const n = palette.filtered().length;
  if (e.key === 'ArrowDown') { e.preventDefault(); palette.active = (palette.active + 1) % n; palette.highlight(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); palette.active = (palette.active - 1 + n) % n; palette.highlight(); }
  else if (e.key === 'Enter') { e.preventDefault(); palette.run(palette.active); }
  else if (e.key === 'Escape') { e.preventDefault(); palette.close(); }
});
palette.el.addEventListener('mousedown', (e) => { if (e.target === palette.el) palette.close(); });
$('#open-palette').addEventListener('click', () => palette.open());
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' || (e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
    e.preventDefault(); palette.toggle();
  }
});

/* ---------------- Журнал: сегменты-фильтры со счётчиками ---------------- */
function updateSegCounts() {
  document.querySelectorAll('#log-seg button').forEach((b) => {
    const f = b.dataset.f;
    b.querySelector('span').textContent = store.records.filter((r) => !f || r.state === f).length;
  });
}
$('#log-seg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  document.querySelectorAll('#log-seg button').forEach((x) => x.classList.toggle('on', x === b));
  $('#log-filter').value = b.dataset.f;
  $('#log-filter').dispatchEvent(new Event('change'));
});
['notification:rejected', 'notification:processed', 'notification:cancelled'].forEach((ev) => bus.subscribe(ev, updateSegCounts));

/* ---------------- Настройки ---------------- */
document.querySelectorAll('.btn-save').forEach((b) => b.addEventListener('click', () => $('#s-save').click()));

// Очистка журнала — подтверждение повторным нажатием (как в «опасной зоне» Vercel/GitHub)
let clearArmed = null;
document.addEventListener('click', (e) => {
  const btn = e.target.closest('#s-clear');
  if (!btn) return;
  if (clearArmed) { clearTimeout(clearArmed); clearArmed = null; btn.textContent = 'Очистить журнал'; btn.classList.remove('armed'); setTimeout(updateSegCounts); return; }
  e.stopPropagation();
  btn.textContent = 'Нажмите ещё раз для подтверждения';
  btn.classList.add('armed');
  clearArmed = setTimeout(() => { clearArmed = null; btn.textContent = 'Очистить журнал'; btn.classList.remove('armed'); }, 3000);
}, true);

/* ---------------- Старт ---------------- */
syncComposer();
updateSegCounts();

// подписи для кнопок-иконок (доступность)
document.querySelectorAll('[data-tip]').forEach((b) => b.setAttribute('aria-label', b.dataset.tip));

// для скриншотов: ?demo&open=channels | strategy | palette
(() => {
  const o = new URLSearchParams(location.search).get('open');
  if (o === 'palette') palette.open();
  else if (o && MENUS[o]) menu.open($(`[data-menu="${o}"]`), MENUS[o]);
})();

/* =========================================================================
 *  ОБОЛОЧКА КАБИНЕТА: меню, главная страница, шаги создания рассылки
 * ========================================================================= */
const sendTab = () => $('[data-tab="send"]');

// раскрывающаяся группа «Рассылки»
document.querySelectorAll('.nav-group-head').forEach((h) =>
  h.addEventListener('click', () => h.parentElement.classList.toggle('open')));

// переходы по ссылкам data-goto
document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g) openTab($(`[data-tab="${g.dataset.goto}"]`));
});

// большая кнопка «Создать рассылку»
$('#create-btn').addEventListener('click', () => { openTab(sendTab()); $('#f-title').focus(); });

// быстрое создание: только Email или только SMS
document.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#f-channels input').forEach((c) => { c.checked = c.value === b.dataset.quick; });
  syncComposer(); openTab(sendTab()); $('#f-title').focus();
}));

// при открытии вкладки — обновить главную и отметить просмотр истории
const baseOpenTab = openTab;
openTab = function (btn) {
  baseOpenTab(btn);
  if (btn.dataset.tab === 'log') { localStorage.setItem('nh_seen_log', '1'); $('#bell-dot').hidden = true; }
  if (btn.closest('.nav-sub')) btn.closest('.nav-group').classList.add('open');
  renderDashboard();
};

// главная: чек-лист «Давайте начнём», последние рассылки, расходы
function renderDashboard() {
  const recs = store.records;
  const steps = [
    ['Настроить отправителя', 'Укажите имя отправителя и лимиты — их хранит единый объект AppConfig', !!localStorage.getItem('nh_config'), 'settings', 'Открыть настройки'],
    ['Отправить первую рассылку', 'Выберите шаблон, получателя и каналы — и нажмите «Отправить»', recs.length > 0, 'send', 'Создать рассылку'],
    ['Отправить сразу в несколько каналов', 'Email + SMS + Push: стратегия решит, в каком порядке доставлять', recs.some((r) => r.channels.length > 1), 'send', 'Выбрать каналы'],
    ['Проверить результаты', 'Посмотрите в истории, через какие состояния прошло каждое уведомление', !!localStorage.getItem('nh_seen_log'), 'log', 'Открыть историю'],
  ];
  const done = steps.filter((s) => s[2]).length;
  const pct = Math.round((done / steps.length) * 100);
  const next = steps.findIndex((s) => !s[2]);
  $('#onboarding').innerHTML = `
    <div class="ob-head">
      <div class="ring" style="--p:${pct}"><span>${pct}%</span></div>
      <h2>${pct === 100 ? 'Всё готово — платформа настроена' : 'Давайте начнём'}</h2>
    </div>
    <ol class="ob-steps">${steps.map(([t, d, ok, tab, cta], i) => `
      <li class="${ok ? 'done' : ''} ${i === next ? 'next' : ''}">
        <span class="ob-check">${ok ? icon('check') : ''}</span>
        <div class="ob-text"><b>${i + 1}. ${t}</b><small>${d}</small></div>
        ${!ok && i === next ? `<button class="link muted" type="button" data-skip>Сделаю позже</button>
          <button class="btn btn-primary btn-sm" type="button" data-goto="${tab}">${cta}${icon('arrow')}</button>` : ''}
      </li>`).join('')}</ol>`;

  $('#recent').innerHTML = recs.slice(0, 5).map((r) => `
    <li><div class="ch-icons">${r.channels.slice(0, 2).map(chIcon).join('')}</div>
      <div class="rc-body"><b>${esc(r.title)}</b><small>${esc(r.recipient)} · ${new Date(r.time).toLocaleTimeString('ru-RU')}</small></div>
      ${stateBadge(r.state, r.stateLabel)}</li>`).join('') ||
    '<li class="rc-empty">Здесь появятся ваши рассылки, как только вы отправите первую</li>';

  const cost = recs.flatMap((r) => r.results || []).filter((x) => x.ok).reduce((a, x) => a + (x.cost || 0), 0);
  $('#top-cost').textContent = '₸' + cost;
  $('#nav-log-n').textContent = recs.length || '';
}
$('#onboarding').addEventListener('click', (e) => {
  if (e.target.closest('[data-skip]')) e.target.closest('li').classList.add('skipped');
});

// шаги мастера на вкладке «Новая рассылка»
function updateWizard(sent) {
  const f = readForm();
  const state = [!!f.recipient.trim(), !!(f.title.trim() && f.body.trim()), f.channels.length > 0, !!sent];
  let current = state.indexOf(false);
  document.querySelectorAll('#wizard li').forEach((li, i) => {
    li.classList.toggle('done', state[i]);
    li.classList.toggle('current', i === current);
  });
}
['input', 'change'].forEach((ev) => $('#compose').addEventListener(ev, () => updateWizard(false)));
document.addEventListener('click', (e) => { if (e.target.closest('#menu')) setTimeout(() => updateWizard(false)); });

['notification:rejected', 'notification:processed', 'notification:cancelled'].forEach((ev) =>
  bus.subscribe(ev, () => { renderDashboard(); if (ev === 'notification:processed') { updateWizard(true); $('#bell-dot').hidden = false; } }));

renderDashboard();
updateWizard(false);
$('#bell-dot').hidden = !store.records.length || !!localStorage.getItem('nh_seen_log');
