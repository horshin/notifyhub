/* =========================================================================
 *  МОДУЛЬ «АДМИНКА» — ПРЕДСТАВЛЕНИЕ
 *  Отрисовка страниц и обработка действий. С моделью общается через
 *  orderService (Command, Factory Method) и подписки на события (Observer).
 * ========================================================================= */

const view = { wh: '', slot: '', status: 'active', q: '', courier: '', date: todayStr(), selected: null, collapsed: {}, userRole: 'client' };
const STATUS_GROUPS = {
  active: [['new', 'Новые'], ['picked', 'Собраны'], ['shipped', 'В пути']],
  delivered: [['delivered', 'Доставлены']],
  cancelled: [['cancelled', 'Отменены']],
};
const ACTION_BTNS = [
  ['pick', 'Собрать заказ', 'btn-primary'], ['ship', 'Передать курьеру', 'btn-primary'],
  ['deliver', 'Доставлен', 'btn-ok'], ['cancel', 'Отменить заказ', 'btn-danger-outline'],
];
const fmtTime = (iso) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
const fmtDate = (iso) => new Date(iso).toLocaleDateString('ru-RU');
const orderPill = (s) => `<span class="pill o-${s}">${ORDER_LABELS[s]}</span>`;
const options = (list, sel) => list.map(([v, t]) => `<option value="${v}" ${v === sel ? 'selected' : ''}>${esc(t)}</option>`).join('');

/* ---------------- Боковое меню: склады ---------------- */
function renderWarehouses() {
  const cities = [...new Set(WAREHOUSES.map((w) => w.city))];
  const count = (id) => adminStore.data.orders.filter((o) => (!id || o.warehouse === id) && o.state === 'new').length;
  $('#wh-list').innerHTML = `<button class="wh ${view.wh ? '' : 'on'}" data-wh=""><i></i><span>Все склады</span><em>${count('')}</em></button>` +
    cities.map((c) => `<div class="wh-city">${c}</div>` + WAREHOUSES.filter((w) => w.city === c).map((w) =>
      `<button class="wh ${view.wh === w.id ? 'on' : ''}" data-wh="${w.id}"><i></i><span>${esc(w.name)}</span><em>${count(w.id) || ''}</em></button>`).join('')).join('');
  $('#nav-orders-n').textContent = count('') || '';
  if ($('#side-search').value) applySideFilter();
}
$('#wh-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-wh]');
  if (!b) return;
  view.wh = b.dataset.wh; view.selected = null;
  openTab($('[data-tab="orders"]'));
  renderAdmin();
});
/* ---------------- Поиск в боковом меню ----------------
 * Фильтрует разделы меню и склады по мере ввода, ниже показывает найденные заказы.
 * Enter открывает единственный найденный раздел или ищет по заказам, Esc очищает. */
const norm = (t) => t.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const hits = (text, q) => q.split(' ').every((w) => norm(text).includes(w));

function findOrders(q) {
  const digits = q.replace(/\D/g, '');
  return adminStore.data.orders.filter((o) => {
    const c = adminStore.user(o.client);
    return hits(`${o.id} ${c.name} ${o.address}`, q) || (digits.length >= 3 && (String(o.id).includes(digits) || c.phone.replace(/\D/g, '').includes(digits)));
  }).slice(0, 6);
}

function applySideFilter() {
  const q = norm($('#side-search').value);
  const nav = $('#tabs');
  // склады
  let whShown = 0;
  document.querySelectorAll('#wh-list .wh').forEach((b) => {
    const w = whById(b.dataset.wh);
    const ok = !q || (w ? hits(`${w.name} ${w.city} склад`, q) : false);
    b.hidden = !ok; whShown += ok && w ? 1 : 0;
  });
  document.querySelectorAll('#wh-list .wh-city').forEach((c) => {
    let n = c.nextElementSibling, any = false;
    while (n && !n.classList.contains('wh-city')) { if (!n.hidden) any = true; n = n.nextElementSibling; }
    c.hidden = !!q && !any;
  });
  // разделы меню
  let navShown = 0;
  nav.querySelectorAll(':scope > button[data-tab]').forEach((b) => {
    const ok = !q || hits(`${b.textContent} ${b.dataset.title} ${b.dataset.keys || ''}`, q);
    b.hidden = !ok; navShown += ok ? 1 : 0;
  });
  nav.querySelectorAll('.nav-group').forEach((g) => {
    const headHit = q && hits(g.querySelector('.nav-group-head').textContent, q);
    let any = false;
    g.querySelectorAll('.nav-sub [data-tab]').forEach((b) => {
      const ok = !q || headHit || hits(`${b.textContent} ${b.dataset.title} ${b.dataset.keys || ''}`, q);
      b.hidden = !ok; if (ok) { any = true; if (q) navShown++; }
    });
    g.hidden = !!q && !any;
    if (q) { if (!('was' in g.dataset)) g.dataset.was = g.classList.contains('open') ? '1' : ''; g.classList.toggle('open', any); }
    else if ('was' in g.dataset) { g.classList.toggle('open', g.dataset.was === '1' || !!g.querySelector('.active')); delete g.dataset.was; }
  });
  // заказы
  const box = $('#side-found');
  const orders = q.length >= 2 ? findOrders(q) : [];
  box.hidden = !q;
  box.innerHTML = !q ? '' : orders.length
    ? `<div class="sf-title">Заказы</div>` + orders.map((o) => `<button class="sf-item" data-order="${o.id}"><span>№${o.id} · ${esc(adminStore.user(o.client).name)}</span><small>${ORDER_LABELS[o.state]} · ${esc(whById(o.warehouse).short)}</small></button>`).join('')
    : (navShown || whShown ? '' : '<div class="sf-empty">Ничего не найдено</div>');
}

$('#side-search').addEventListener('input', applySideFilter);
$('#side-search').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.target.value = ''; applySideFilter(); return; }
  if (e.key !== 'Enter') return;
  const visible = [...document.querySelectorAll('#tabs [data-tab]')].filter((b) => !b.hidden && !b.closest('.nav-group[hidden]'));
  const order = document.querySelectorAll('#side-found [data-order]');
  if (order.length === 1) { order[0].click(); return; }
  if (visible.length === 1 && !order.length) { openTab(visible[0]); return; }
  view.q = e.target.value.trim(); $('#o-search').value = view.q;
  openTab($('[data-tab="orders"]')); renderOrders();
});
$('#side-found').addEventListener('click', (e) => {
  const b = e.target.closest('[data-order]');
  if (!b) return;
  const o = adminStore.order(+b.dataset.order);
  view.selected = o.id; view.q = ''; $('#o-search').value = ''; view.wh = '';
  view.status = Object.keys(STATUS_GROUPS).find((k) => STATUS_GROUPS[k].some(([s]) => s === o.state));
  openTab($('[data-tab="orders"]')); renderAdmin();
});

/* ---------------- Заказы ---------------- */
function filteredOrders(ignoreSlot) {
  const q = view.q.toLowerCase();
  return adminStore.data.orders.filter((o) => {
    const c = adminStore.user(o.client);
    return o.date === view.date && (!view.wh || o.warehouse === view.wh) && (ignoreSlot || !view.slot || o.slot === view.slot) &&
      (!view.courier || o.courier === view.courier) &&
      (!q || String(o.id).includes(q) || c.name.toLowerCase().includes(q) || c.phone.replace(/\s/g, '').includes(q.replace(/\s/g, '')));
  });
}

function renderOrders() {
  const base = filteredOrders(true);
  const inStatus = (o) => STATUS_GROUPS[view.status].some(([s]) => s === o.state);

  // слоты доставки: новые / всего
  $('#o-slots').innerHTML = [['', 'Все интервалы']].concat(SLOTS.map((s) => [s, s])).map(([s, t]) => {
    const list = base.filter((o) => !s || o.slot === s);
    return `<button class="slot ${view.slot === s ? 'on' : ''}" data-slot="${s}"><b>${t}</b>
      <span class="n-new" title="Новые">${list.filter((o) => o.state === 'new').length}</span>
      <span class="n-all" title="Всего">${list.length}</span></button>`;
  }).join('');

  document.querySelectorAll('#o-status button').forEach((b) => b.classList.toggle('on', b.dataset.s === view.status));
  const all = filteredOrders();
  const shown = all.filter(inStatus);
  $('#o-total').innerHTML = `Всего заказов: <b>${shown.length}</b> из ${adminStore.data.orders.filter((o) => o.date === view.date).length}`;

  $('#o-list').innerHTML = STATUS_GROUPS[view.status].map(([s, title]) => {
    const list = all.filter((o) => o.state === s).sort((a, b) => a.created.localeCompare(b.created));
    const open = !view.collapsed[s];
    return `<div class="o-group ${open ? 'open' : ''}">
      <button class="o-group-head" data-group="${s}"><svg class="chev"><use href="#i-chev" /></svg>${title}
        <span class="badge-n">${list.length}</span>${s === 'new' && list.length ? `<span class="badge-warn">${list.length}</span>` : ''}</button>
      ${open ? list.map((o) => {
        const c = adminStore.user(o.client);
        return `<div class="o-item ${view.selected === o.id ? 'sel' : ''}" data-id="${o.id}">
          <div class="o-row"><span>${fmtDate(o.created)} ${fmtTime(o.created)}</span><span class="mono">№${o.id}</span></div>
          <div class="o-row"><b>${esc(c.name)}</b><b>${money(adminStore.total(o))}</b></div>
          <div class="o-row"><span class="o-ics">${c.channels.map(chIcon).join('')}</span><span class="muted xs">${esc(whById(o.warehouse).short)} · ${o.slot}</span></div>
        </div>`;
      }).join('') || '<div class="o-empty">Нет заказов</div>' : ''}
    </div>`;
  }).join('');
  renderOrderDetail();
}

function renderOrderDetail() {
  const o = view.selected && adminStore.order(view.selected);
  if (!o) {
    $('#o-detail').innerHTML = `<div class="o-placeholder"><div class="empty-icon"><svg><use href="#i-box" /></svg></div>
      <p>Выберите заказ в списке слева</p></div>`;
    return;
  }
  const c = adminStore.user(o.client);
  const ctx = new OrderContext(structuredClone(o));
  const wh = whById(o.warehouse);
  const stock = adminStore.data.stock[o.warehouse];
  $('#o-detail').innerHTML = `
    <div class="od-head">
      <h2>#${o.id}</h2><span>${wh.city}</span><span class="od-addr">${esc(o.address)}</span>
      <span class="push-right muted">${fmtDate(o.created)} ${fmtTime(o.created)}</span>
      <button class="icon-btn" data-close data-tip="Закрыть"><svg><use href="#i-x" /></svg></button>
    </div>
    <div class="od-actions">
      ${ACTION_BTNS.map(([a, t, cls]) => `<button class="btn btn-sm ${cls}" data-act="${a}" ${ctx.can(a) ? '' : 'disabled'}>${t}</button>`).join('')}
      <button class="btn btn-sm" data-act="undo" data-tip="Отменить последнее действие" ${orderService.history.size ? '' : 'disabled'}><svg><use href="#i-undo" /></svg></button>
      <button class="btn btn-sm" data-act="print">Накладная</button>
      <span class="push-right">${orderPill(o.state)}</span>
    </div>
    <div class="od-body">
      <section>
        <h3>${esc(c.name)}</h3>
        <dl>
          <dt>Контакты</dt><dd>${esc(c.phone)} <span class="muted">· ${esc(c.email)}</span></dd>
          <dt>Тип клиента</dt><dd>Физическое лицо</dd>
          <dt>Уведомления</dt><dd><span class="ch-icons">${c.channels.map(chIcon).join('')}</span><button class="link" data-goto="users">изменить</button></dd>
          <dt>Комментарий</dt><dd>${esc(o.comment) || '<span class="muted">—</span>'}</dd>
        </dl>
      </section>
      <section>
        <h3>Доставка</h3>
        <dl>
          <dt>Склад</dt><dd>${esc(wh.name)}</dd>
          <dt>Дата</dt><dd>${fmtDate(o.date + 'T12:00')}</dd>
          <dt>Интервал</dt><dd>${o.slot}</dd>
          <dt>Адрес</dt><dd>${esc(wh.city)}, ${esc(o.address)}</dd>
          <dt>Курьер</dt><dd><select id="od-courier" class="select-sm" ${['delivered', 'cancelled'].includes(o.state) ? 'disabled' : ''}>
            <option value="">Не назначен</option>${options(COURIERS.map((x) => [x, x]), o.courier)}</select></dd>
        </dl>
      </section>
      <section>
        <h3>Товары</h3>
        <table class="table mini">
          <thead><tr><th>Товар</th><th>Кол-во</th><th>Цена</th><th>Сумма</th><th>На складе</th></tr></thead>
          <tbody>${o.items.map((i) => { const p = prById(i.product); return `<tr><td>${esc(p.name)}</td><td>${i.qty}</td><td>${money(p.price)}</td>
            <td><b>${money(p.price * i.qty)}</b></td><td class="${stock[i.product] < i.qty && o.state === 'new' ? 'low' : 'muted'}">${stock[i.product]} шт.</td></tr>`; }).join('')}</tbody>
        </table>
        <div class="od-total">Сумма за товары: <b>${money(adminStore.total(o))}</b></div>
      </section>
      <section class="od-two">
        <div>
          <h3>История статусов</h3>
          <ol class="timeline">${o.history.map((h) => `<li class="o-${h.state}"><i></i><b>${ORDER_LABELS[h.state]}</b><span>${fmtTime(h.time)}</span></li>`).join('')}</ol>
        </div>
        <div>
          <h3>Уведомления клиенту</h3>
          <ul class="od-notes">${o.notifications.map((n) => `<li><span class="ch-icons">${n.channels.map(chIcon).join('')}</span>
            <div><b>${esc(n.title)}</b><small>${fmtTime(n.time)} · ${esc(n.id)}</small></div>${stateBadge(n.state, n.label)}</li>`).join('') ||
            '<li class="muted">При смене статуса клиенту автоматически уйдёт уведомление</li>'}</ul>
        </div>
      </section>
    </div>`;
}

$('#o-slots').addEventListener('click', (e) => { const b = e.target.closest('[data-slot]'); if (b) { view.slot = b.dataset.slot; renderOrders(); } });
$('#o-status').addEventListener('click', (e) => { const b = e.target.closest('[data-s]'); if (b) { view.status = b.dataset.s; view.selected = null; renderOrders(); } });
$('#o-courier').addEventListener('change', (e) => { view.courier = e.target.value; renderOrders(); });
$('#o-date').addEventListener('change', (e) => { view.date = e.target.value; view.selected = null; renderOrders(); });
$('#o-search').addEventListener('input', (e) => { view.q = e.target.value.trim(); renderOrders(); });
$('#o-list').addEventListener('click', (e) => {
  const g = e.target.closest('[data-group]');
  if (g) { view.collapsed[g.dataset.group] = !view.collapsed[g.dataset.group]; renderOrders(); return; }
  const it = e.target.closest('[data-id]');
  if (it) { view.selected = +it.dataset.id; renderOrders(); }
});
$('#o-detail').addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) { view.selected = null; renderOrders(); return; }
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  try {
    if (act === 'print') { toast(`Накладная к заказу №${view.selected} сформирована`, 'ok'); return; }
    if (act === 'undo') { const cmd = orderService.undo(); toast(`Отменено действие «${ACTION_LABELS[cmd.action]}» для №${cmd.orderId}`, 'warn'); }
    else { orderService.run(view.selected, act); toast(`Заказ №${view.selected}: ${ORDER_LABELS[adminStore.order(view.selected).state]}`, 'ok'); }
  } catch (err) { toast(err.message, 'err'); }
  renderAdmin();
});
$('#o-detail').addEventListener('change', (e) => {
  if (e.target.id === 'od-courier') { orderService.setCourier(view.selected, e.target.value); renderAdmin(); }
});

/* ---------------- Остатки ---------------- */
function renderStock() {
  const st = adminStore.data.stock;
  $('#stock-cards').innerHTML = WAREHOUSES.map((w) => {
    const units = PRODUCTS.reduce((a, p) => a + st[w.id][p.id], 0);
    const value = PRODUCTS.reduce((a, p) => a + st[w.id][p.id] * p.price, 0);
    const low = PRODUCTS.filter((p) => st[w.id][p.id] < 5).length;
    return `<div class="stat wh-card"><span><i style="background:var(--primary)"></i>${esc(w.city)} · ${esc(w.name)}</span>
      <b>${units} шт.</b><small>на сумму ${money(value)}${low ? ` · <em>заканчивается: ${low}</em>` : ''}</small></div>`;
  }).join('');
  $('#stock-body').innerHTML = PRODUCTS.map((p) => `<tr><td><b>${esc(p.name)}</b></td><td>${money(p.price)}</td>
    ${WAREHOUSES.map((w) => `<td class="num ${st[w.id][p.id] < 5 ? 'low' : ''}">${st[w.id][p.id]}</td>`).join('')}
    <td class="num"><b>${WAREHOUSES.reduce((a, w) => a + st[w.id][p.id], 0)}</b></td></tr>`).join('');
}

/* ---------------- Оприходование и перемещение ---------------- */
const whOptions = (sel) => options(WAREHOUSES.map((w) => [w.id, `${w.city} · ${w.name}`]), sel);
const prOptions = (sel) => options(PRODUCTS.map((p) => [p.id, p.name]), sel);

function renderDocs(type) {
  const rows = adminStore.data.docs.filter((d) => d.type === type);
  $(`#${type}-body`).innerHTML = rows.map((d) => `<tr><td class="mono">${d.number}</td><td>${fmtDate(d.time)} ${fmtTime(d.time)}</td>
    ${type === 'transfer' ? `<td>${esc(whById(d.from).short)} → ${esc(whById(d.to).short)}</td>` : `<td>${esc(whById(d.to).name)}</td><td>${esc(d.supplier)}</td>`}
    <td>${esc(prById(d.product).name)}</td><td class="num"><b>${d.qty}</b></td><td><span class="pill s-delivered">Проведён</span></td></tr>`).join('');
  $(`#${type}-empty`).style.display = rows.length ? 'none' : 'block';
}
function updateTransferHint() {
  const from = $('#tr-from').value, p = $('#tr-product').value;
  $('#tr-hint').textContent = `Доступно на складе отправления: ${adminStore.data.stock[from][p]} шт.`;
}
function initDocForms() {
  $('#rc-to').innerHTML = whOptions('w1'); $('#rc-product').innerHTML = prOptions('p1');
  $('#tr-from').innerHTML = whOptions('w1'); $('#tr-to').innerHTML = whOptions('w2'); $('#tr-product').innerHTML = prOptions('p1');
  ['#tr-from', '#tr-product'].forEach((s) => $(s).addEventListener('change', updateTransferHint));
}
function postDoc(type, data, form) {
  try {
    const d = orderService.postDocument(type, data);
    toast(`${d.title} ${d.number} проведено`, 'ok');
    form.querySelector('[name=qty]').value = '';
  } catch (err) { toast(err.message, 'err'); }
  renderAdmin();
}
$('#rc-form').addEventListener('submit', (e) => {
  e.preventDefault();
  postDoc('receipt', { to: $('#rc-to').value, product: $('#rc-product').value, qty: +$('#rc-qty').value, supplier: $('#rc-supplier').value }, e.target);
});
$('#tr-form').addEventListener('submit', (e) => {
  e.preventDefault();
  postDoc('transfer', { from: $('#tr-from').value, to: $('#tr-to').value, product: $('#tr-product').value, qty: +$('#tr-qty').value }, e.target);
});

/* ---------------- Пользователи ---------------- */
function renderUsers() {
  document.querySelectorAll('#u-role button').forEach((b) => b.classList.toggle('on', b.dataset.r === view.userRole));
  const list = adminStore.data.users.filter((u) => (view.userRole === 'client') === (u.role === 'client'));
  $('#users-body').innerHTML = list.map((u) => {
    const orders = adminStore.data.orders.filter((o) => o.client === u.id).length;
    return `<tr><td><div class="u-name"><span class="avatar sm">${u.name.split(' ').map((x) => x[0]).join('').slice(0, 2)}</span><b>${esc(u.name)}</b></div></td>
      <td>${ROLE_NAMES[u.role]}</td><td>${esc(u.phone)}<br><span class="muted xs">${esc(u.email)}</span></td>
      <td>${u.warehouse ? esc(whById(u.warehouse).name) : esc(u.city)}</td>
      <td><div class="ch-toggle">${['email', 'sms', 'push', 'telegram'].map((c) =>
        `<button class="${u.channels.includes(c) ? 'on' : ''}" data-uid="${u.id}" data-ch="${c}" data-tip="${CHANNEL_NAMES[c]}">${icon(c)}</button>`).join('')}</div></td>
      <td class="num">${u.role === 'client' ? orders : '—'}</td></tr>`;
  }).join('');
}
$('#u-role').addEventListener('click', (e) => { const b = e.target.closest('[data-r]'); if (b) { view.userRole = b.dataset.r; renderUsers(); } });
$('#users-body').addEventListener('click', (e) => {
  const b = e.target.closest('[data-ch]');
  if (!b) return;
  const u = adminStore.user(b.dataset.uid);
  u.channels = u.channels.includes(b.dataset.ch) ? u.channels.filter((c) => c !== b.dataset.ch) : [...u.channels, b.dataset.ch];
  if (!u.channels.length) { u.channels = [b.dataset.ch]; toast('Нужен хотя бы один канал уведомлений', 'warn'); }
  adminStore.save(); renderUsers();
});

/* ---------------- Общая перерисовка ---------------- */
function renderAdmin() {
  renderWarehouses(); renderOrders(); renderStock(); renderUsers();
  renderDocs('receipt'); renderDocs('transfer'); updateTransferHint();
}
['order:changed', 'stock:posted'].forEach((ev) => bus.subscribe(ev, () => setTimeout(renderAdmin)));

$('#o-date').value = view.date;
$('#o-courier').innerHTML = '<option value="">Все курьеры</option>' + options(COURIERS.map((x) => [x, x]), '');
initDocForms();
(() => {
  const p = new URLSearchParams(location.search);
  if (p.has('demo') && !adminStore.data.docs.length) {      // демо: пара документов и собранный заказ
    orderService.postDocument('receipt', { to: 'w1', product: 'p6', qty: 20, supplier: 'ТОО «АгроПоставка»' });
    orderService.postDocument('transfer', { from: 'w1', to: 'w2', product: 'p6', qty: 5 });
    orderService.run(7400101, 'pick');
    $('#toasts').innerHTML = '';
    view.selected = 7400101;
  }
  if (view.selected) return;
  if (p.get('order')) view.selected = +p.get('order');
  else if (!p.get('tab') || p.get('tab') === 'orders') view.selected = adminStore.data.orders.find((o) => o.state === 'new')?.id || null;
})();
renderAdmin();
