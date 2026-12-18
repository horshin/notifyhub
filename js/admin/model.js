/* =========================================================================
 *  МОДУЛЬ «АДМИНКА» — МОДЕЛЬ
 *  Заказы, склады, документы движения товаров, пользователи.
 *
 *  Паттерны модуля:
 *   • State            — статусы заказа (OrderState и наследники)
 *   • Command          — действия с заказом с возможностью отмены (OrderActionCommand)
 *   • Factory Method   — создание складских документов (DocumentFactory)
 *   • Template Method  — общий алгоритм проведения документа (WarehouseDocument.post)
 *   • Observer → Facade — смена статуса заказа порождает уведомление клиенту
 *   • Prototype        — тексты уведомлений берутся клонированием шаблонов
 *
 *  Все данные вымышленные (демо).
 * ========================================================================= */

/* ---------------- Справочники ---------------- */
const WAREHOUSES = [
  { id: 'w1', city: 'Алматы', name: 'Склад «Север»', short: 'Север' },
  { id: 'w2', city: 'Алматы', name: 'Склад «Юг»', short: 'Юг' },
  { id: 'w3', city: 'Астана', name: 'Склад «Есиль»', short: 'Есиль' },
];
const PRODUCTS = [
  { id: 'p1', name: 'Молоко 3,2%, 1 л', price: 520 },
  { id: 'p2', name: 'Хлеб пшеничный', price: 280 },
  { id: 'p3', name: 'Яйца С1, 10 шт', price: 1150 },
  { id: 'p4', name: 'Яблоки, 1 кг', price: 890 },
  { id: 'p5', name: 'Сыр твёрдый, 300 г', price: 1990 },
  { id: 'p6', name: 'Кофе молотый, 250 г', price: 3490 },
  { id: 'p7', name: 'Вода питьевая, 5 л', price: 650 },
  { id: 'p8', name: 'Рис длиннозёрный, 1 кг', price: 720 },
  { id: 'p9', name: 'Филе курицы, 1 кг', price: 2390 },
  { id: 'p10', name: 'Бананы, 1 кг', price: 990 },
];
const SLOTS = ['08–10', '10–12', '12–14', '14–16', '16–18', '18–20', '20–22'];
const COURIERS = ['Ерлан К.', 'Асель Т.', 'Бауыржан С.', 'Динара М.'];
const ROLE_NAMES = { client: 'Клиент', storekeeper: 'Кладовщик', operator: 'Оператор', courier: 'Курьер' };

const whById = (id) => WAREHOUSES.find((w) => w.id === id);
const prById = (id) => PRODUCTS.find((p) => p.id === id);
const todayStr = () => new Date().toISOString().slice(0, 10);
const money = (n) => n.toLocaleString('ru-RU') + ' ₸';

/* ---------------- 1. STATE: статусы заказа ----------------
 * Каждый статус — отдельный класс. Он сам решает, какие действия разрешены,
 * поэтому в интерфейсе и сервисе нет длинных if/switch по статусам. */
class OrderState {
  constructor(ctx) { this.ctx = ctx; }
  get name() { return 'base'; }
  get label() { return ''; }
  get actions() { return []; }                       // разрешённые действия
  pick()    { throw new Error(`Нельзя собрать заказ в статусе «${this.label}»`); }
  ship()    { throw new Error(`Нельзя передать курьеру заказ в статусе «${this.label}»`); }
  deliver() { throw new Error(`Нельзя отметить доставленным заказ в статусе «${this.label}»`); }
  cancel()  { throw new Error(`Нельзя отменить заказ в статусе «${this.label}»`); }
}
class NewOrderState extends OrderState {
  get name() { return 'new'; }
  get label() { return 'Новый'; }
  get actions() { return ['pick', 'cancel']; }
  pick()   { this.ctx.setState(PickedOrderState); }
  cancel() { this.ctx.setState(CancelledOrderState); }
}
class PickedOrderState extends OrderState {
  get name() { return 'picked'; }
  get label() { return 'Собран'; }
  get actions() { return ['ship', 'cancel']; }
  ship()   { this.ctx.setState(ShippedOrderState); }
  cancel() { this.ctx.setState(CancelledOrderState); }
}
class ShippedOrderState extends OrderState {
  get name() { return 'shipped'; }
  get label() { return 'В пути'; }
  get actions() { return ['deliver']; }
  deliver() { this.ctx.setState(DeliveredOrderState); }
  cancel()  { throw new Error('Заказ уже у курьера — отменить нельзя, оформите возврат'); }
}
class DeliveredOrderState extends OrderState {
  get name() { return 'delivered'; }
  get label() { return 'Доставлен'; }
}
class CancelledOrderState extends OrderState {
  get name() { return 'cancelled'; }
  get label() { return 'Отменён'; }
}
const ORDER_STATES = { new: NewOrderState, picked: PickedOrderState, shipped: ShippedOrderState, delivered: DeliveredOrderState, cancelled: CancelledOrderState };
const ORDER_LABELS = Object.fromEntries(Object.entries(ORDER_STATES).map(([k, S]) => [k, new S().label]));

/** Контекст State: оборачивает запись заказа и хранит текущий объект-состояние. */
class OrderContext {
  constructor(record) {
    this.record = record;
    this.state = new ORDER_STATES[record.state](this);
  }
  setState(StateClass) {
    this.state = new StateClass(this);
    this.record.state = this.state.name;
    this.record.history.push({ state: this.state.name, time: new Date().toISOString() });
  }
  can(action) { return this.state.actions.includes(action); }
}

/* ---------------- 2. TEMPLATE METHOD + FACTORY METHOD: документы ----------------
 * Проведение любого документа идёт по одному алгоритму: проверить → применить → вернуть запись.
 * Подклассы переопределяют только шаги validate() и apply(). */
class WarehouseDocument {
  constructor(data) { this.data = data; }
  get type() { return 'base'; }
  get title() { return 'Документ'; }
  post(stock) {                                      // шаблонный метод
    this.validate(stock);
    this.apply(stock);
    return { ...this.data, type: this.type, title: this.title, time: new Date().toISOString() };
  }
  validate() {
    const { product, qty } = this.data;
    if (!prById(product)) throw new Error('Выберите товар');
    if (!(qty > 0)) throw new Error('Количество должно быть больше нуля');
  }
  apply() { throw new Error('Метод apply() должен быть переопределён'); }
}

class ReceiptDocument extends WarehouseDocument {
  get type() { return 'receipt'; }
  get title() { return 'Оприходование'; }
  validate(stock) {
    super.validate(stock);
    if (!whById(this.data.to)) throw new Error('Выберите склад');
    if (!this.data.supplier?.trim()) throw new Error('Укажите поставщика');
  }
  apply(stock) { stock[this.data.to][this.data.product] += this.data.qty; }
}

class TransferDocument extends WarehouseDocument {
  get type() { return 'transfer'; }
  get title() { return 'Перемещение'; }
  validate(stock) {
    super.validate(stock);
    const { from, to, product, qty } = this.data;
    if (!whById(from) || !whById(to)) throw new Error('Выберите оба склада');
    if (from === to) throw new Error('Склад отправления и склад получения совпадают');
    if (stock[from][product] < qty) throw new Error(`На складе «${whById(from).short}» только ${stock[from][product]} шт.`);
  }
  apply(stock) {
    stock[this.data.from][this.data.product] -= this.data.qty;
    stock[this.data.to][this.data.product] += this.data.qty;
  }
}

/** Factory Method: интерфейс создаёт документ по типу и не знает конкретных классов. */
class DocumentFactory {
  static #registry = { receipt: ReceiptDocument, transfer: TransferDocument };
  static create(type, data) {
    const Doc = DocumentFactory.#registry[type];
    if (!Doc) throw new Error(`Неизвестный тип документа: ${type}`);
    return new Doc(data);
  }
}

/* ---------------- Хранилище админки (localStorage) ---------------- */
function seedAdmin() {
  const stock = {};
  WAREHOUSES.forEach((w, wi) => {
    stock[w.id] = {};
    PRODUCTS.forEach((p, pi) => { stock[w.id][p.id] = ((pi * 7 + wi * 11) % 23) + 3; });
  });
  stock.w2.p6 = 2; stock.w3.p9 = 1;                  // мало на складе — для подсветки

  const users = [
    { id: 'u1', role: 'client', name: 'Айдана Сериккызы', phone: '+7 701 482 19 07', email: 'aidana.s@mail.kz', city: 'Алматы', channels: ['sms', 'push'] },
    { id: 'u2', role: 'client', name: 'Тимур Ахметов', phone: '+7 777 305 62 41', email: 't.akhmetov@gmail.com', city: 'Алматы', channels: ['push'] },
    { id: 'u3', role: 'client', name: 'Мадина Исаева', phone: '+7 705 911 27 80', email: 'madina_isaeva@inbox.kz', city: 'Алматы', channels: ['email'] },
    { id: 'u4', role: 'client', name: 'Ержан Касымов', phone: '+7 747 260 13 95', email: 'erzhan.k@gmail.com', city: 'Астана', channels: ['sms', 'telegram'] },
    { id: 'u5', role: 'client', name: 'Алия Нурланова', phone: '+7 702 638 44 12', email: 'aliya.nur@mail.kz', city: 'Алматы', channels: ['email', 'sms'] },
    { id: 'u6', role: 'client', name: 'Руслан Беков', phone: '+7 775 150 89 36', email: 'beko.ruslan@gmail.com', city: 'Астана', channels: ['push', 'sms'] },
    { id: 'u7', role: 'client', name: 'Камила Жумабаева', phone: '+7 708 427 70 53', email: 'kamila.zh@yandex.kz', city: 'Алматы', channels: ['telegram'] },
    { id: 'u8', role: 'client', name: 'Даурен Оспанов', phone: '+7 771 893 06 28', email: 'd.ospanov@mail.kz', city: 'Астана', channels: ['sms'] },
    { id: 's1', role: 'storekeeper', name: 'Нурлан Абенов', phone: '+7 700 214 58 61', email: 'sklad.sever@notifyhub.kz', warehouse: 'w1', channels: ['telegram'] },
    { id: 's2', role: 'storekeeper', name: 'Сауле Маратова', phone: '+7 707 342 91 17', email: 'sklad.yug@notifyhub.kz', warehouse: 'w2', channels: ['sms'] },
    { id: 's3', role: 'storekeeper', name: 'Арман Тулегенов', phone: '+7 778 506 23 49', email: 'sklad.esil@notifyhub.kz', warehouse: 'w3', channels: ['push'] },
    { id: 's4', role: 'operator', name: 'Жанна Ким', phone: '+7 701 777 15 02', email: 'operator@notifyhub.kz', city: 'Алматы', channels: ['email'] },
    { id: 's5', role: 'courier', name: 'Ерлан К.', phone: '+7 705 618 30 74', email: 'erlan.k@notifyhub.kz', city: 'Алматы', channels: ['push'] },
    { id: 's6', role: 'courier', name: 'Асель Т.', phone: '+7 747 129 64 88', email: 'asel.t@notifyhub.kz', city: 'Алматы', channels: ['push'] },
  ];

  const streets = {
    'Алматы': ['ул. Жандосова, 58, кв. 112', 'мкр. Аксай-4, 27, кв. 9', 'ул. Розыбакиева, 247а', 'ул. Толе би, 186, кв. 37',
      'мкр. Самал-2, 33', 'ул. Байзакова, 222, офис 3', 'мкр. Орбита-1, 12, кв. 48'],
    'Астана': ['пр. Мангилик Ел, 19, кв. 204', 'ул. Кенесары, 70/1, кв. 15', 'ул. Сыганак, 10, кв. 61'],
  };
  const notes = ['Позвонить за 30 минут', '', 'Домофон не работает, звонить на телефон', '', '', 'Оставить у двери', '',
    'Нужна сдача с 10 000', '', 'Подъезд со двора', '', ''];
  const plan = ['new', 'new', 'picked', 'new', 'shipped', 'delivered', 'new', 'picked', 'shipped', 'new',
    'delivered', 'new', 'cancelled', 'picked', 'new', 'delivered', 'shipped', 'new', 'delivered', 'new'];
  const chain = { new: ['new'], picked: ['new', 'picked'], shipped: ['new', 'picked', 'shipped'],
    delivered: ['new', 'picked', 'shipped', 'delivered'], cancelled: ['new', 'cancelled'] };
  const clients = users.filter((u) => u.role === 'client');
  const day = todayStr();
  const orders = plan.map((state, i) => {
    const client = clients[i % clients.length];
    const wh = client.city === 'Астана' ? 'w3' : (i % 2 ? 'w2' : 'w1');
    const items = [0, 1, 2].slice(0, 1 + (i % 3)).map((k) => ({ product: PRODUCTS[(i * 3 + k * 4) % PRODUCTS.length].id, qty: 1 + ((i + k) % 3) }));
    const created = new Date(); created.setHours(7 + ((i * 5) % 13), (i * 23 + 7) % 60, 0, 0);
    return {
      id: 7400101 + i * 37, date: day, slot: SLOTS[(i * 2) % SLOTS.length], warehouse: wh, client: client.id,
      address: streets[client.city][i % streets[client.city].length], items, state,
      courier: ['shipped', 'delivered'].includes(state) ? COURIERS[i % 2] : '',
      comment: notes[i % notes.length],
      created: created.toISOString(),
      history: chain[state].map((s, k) => ({ state: s, time: new Date(created.getTime() + k * 1800e3).toISOString() })),
      notifications: [],
    };
  });
  return { version: 2, stock, users, orders, docs: [], docSeq: 1 };
}

const adminStore = {
  data: null,
  load(reset) {
    const saved = !reset && JSON.parse(localStorage.getItem('nh_admin') || 'null');
    this.data = saved?.version === 2 ? saved : seedAdmin();
    this.save();
  },
  save() { localStorage.setItem('nh_admin', JSON.stringify(this.data)); },
  order(id) { return this.data.orders.find((o) => o.id === +id); },
  user(id) { return this.data.users.find((u) => u.id === id); },
  total(o) { return o.items.reduce((a, i) => a + prById(i.product).price * i.qty, 0); },
};

/* ---------------- 3. COMMAND: действия с заказом ----------------
 * Каждое действие — объект с execute()/undo(). Перед выполнением команда
 * запоминает заказ и остатки склада, поэтому любое действие можно отменить. */
class OrderActionCommand {
  constructor(service, orderId, action) { Object.assign(this, { service, orderId, action }); }
  execute() {
    const o = adminStore.order(this.orderId);
    this.before = { order: structuredClone(o), stock: structuredClone(adminStore.data.stock[o.warehouse]) };
    this.service.apply(o, this.action);
  }
  undo() { this.service.restore(this.before); }
}

/* ---------------- Сервис заказов и склада ---------------- */
const ACTION_LABELS = { pick: 'Собрать', ship: 'Передать курьеру', deliver: 'Доставлен', cancel: 'Отменить' };

class OrderService {
  constructor(bus) {
    this.bus = bus;
    this.history = new CommandHistory(new EventBus());   // своя история команд для заказов
  }

  run(orderId, action) {
    this.history.run(new OrderActionCommand(this, orderId, action));
  }

  undo() {
    const cmd = this.history.undo();
    if (!cmd) throw new Error('Нет действий для отмены');
    this.bus.emit('order:changed', { order: adminStore.order(cmd.orderId), action: 'undo' });
    return cmd;
  }

  apply(o, action) {
    const ctx = new OrderContext(o);
    const stock = adminStore.data.stock[o.warehouse];
    if (action === 'pick') {
      const lack = ctx.can('pick') && o.items.find((i) => stock[i.product] < i.qty);
      if (lack) throw new Error(`Не хватает товара «${prById(lack.product).name}» на складе «${whById(o.warehouse).short}»`);
      ctx.state.pick();                                  // State сам проверит, разрешён ли переход
      o.items.forEach((i) => { stock[i.product] -= i.qty; });
    } else if (action === 'ship') {
      if (!o.courier) throw new Error('Сначала назначьте курьера');
      ctx.state.ship();
    } else if (action === 'deliver') {
      ctx.state.deliver();
    } else if (action === 'cancel') {
      const wasPicked = o.state === 'picked';
      ctx.state.cancel();
      if (wasPicked) o.items.forEach((i) => { stock[i.product] += i.qty; });   // вернуть на склад
    }
    adminStore.save();
    this.bus.emit('order:changed', { order: o, action });
  }

  restore({ order, stock }) {
    const i = adminStore.data.orders.findIndex((o) => o.id === order.id);
    adminStore.data.orders[i] = order;
    adminStore.data.stock[order.warehouse] = stock;
    adminStore.save();
  }

  setCourier(orderId, courier) {
    adminStore.order(orderId).courier = courier;
    adminStore.save();
    this.bus.emit('order:changed', { order: adminStore.order(orderId), action: 'courier' });
  }

  postDocument(type, data) {
    const doc = DocumentFactory.create(type, data);      // Factory Method
    const rec = doc.post(adminStore.data.stock);         // Template Method
    rec.number = `${type === 'receipt' ? 'ПР' : 'ПМ'}-${String(adminStore.data.docSeq++).padStart(4, '0')}`;
    adminStore.data.docs.unshift(rec);
    adminStore.save();
    this.bus.emit('stock:posted', { doc: rec });
    return rec;
  }
}

/* ---------------- 4. OBSERVER → FACADE: уведомления ----------------
 * Подписчик слушает события админки и отправляет уведомления через NotificationFacade.
 * Тексты — клоны шаблонов-прототипов (Prototype). */
[
  ['order-picked', new MessageTemplate('Заказ собран', 'Заказ №{id} собран', '{name}, ваш заказ №{id} собран и скоро будет передан курьеру.', ['sms', 'push'])],
  ['order-shipped', new MessageTemplate('Заказ в пути', 'Заказ №{id} в пути', '{name}, курьер {courier} везёт ваш заказ. Интервал доставки: {slot}.', ['sms', 'push'])],
  ['order-delivered', new MessageTemplate('Заказ доставлен', 'Заказ №{id} доставлен', '{name}, спасибо за заказ! Будем рады видеть вас снова.', ['push', 'email'], 'low')],
  ['order-cancelled', new MessageTemplate('Заказ отменён', 'Заказ №{id} отменён', '{name}, заказ №{id} отменён. Деньги вернутся на карту в течение 3 дней.', ['sms', 'email'], 'high')],
  ['stock-posted', new MessageTemplate('Движение товара', '{doc}: {product}', '{name}, проведён документ {number}: {product} — {qty} шт. Склад: {warehouse}.', ['telegram'])],
].forEach(([id, t]) => templates.add(id, t));

function notifyUser(user, tplId, vars) {
  const t = templates.get(tplId).fill({ name: user.name.split(' ')[0], ...vars });
  const ch = user.channels.length ? user.channels : ['sms'];
  const to = ch.length === 1 && ch[0] === 'email' ? user.email : user.phone.replace(/\s/g, '');
  const n = new NotificationBuilder().to(to).title(t.title).body(t.body)
    .via(...ch).priority(t.priority).strategy('failover').build();
  return facade.send(n);
}

const orderService = new OrderService(bus);

bus.subscribe('order:changed', ({ order: o, action }) => {
  if (!['pick', 'ship', 'deliver', 'cancel'].includes(action)) return;
  const client = adminStore.user(o.client);
  const n = notifyUser(client, 'order-' + o.state, { id: o.id, courier: o.courier || '—', slot: o.slot });
  o.notifications.unshift({ id: n.id, title: n.title, channels: n.channels, state: n.lifecycle.state.name, label: n.lifecycle.state.label, time: new Date().toISOString() });
  adminStore.save();
});

bus.subscribe('stock:posted', ({ doc }) => {
  const whs = [doc.to, doc.from].filter(Boolean);
  adminStore.data.users.filter((u) => u.role === 'storekeeper' && whs.includes(u.warehouse)).forEach((u) =>
    notifyUser(u, 'stock-posted', { doc: doc.title, number: doc.number, product: prById(doc.product).name, qty: doc.qty, warehouse: whById(u.warehouse).short }));
});

adminStore.load(new URLSearchParams(location.search).has('demo'));
