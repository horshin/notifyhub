/*
 *  behavioral patterns
 *  template method, strategy, observer, command, chain of responsibility,
 *  state, memento
 */

/* 9. template method
 * BaseChannel.send() has fixed steps:
 *   validateAddress → format → transport → result
 * child classes change only some steps
 */
class BaseChannel {
  constructor(name, icon, cost) {
    this.name = name;
    this.icon = icon;
    this.cost = cost; // demo price of one message, tenge (for strategy)
  }

  // template method - child classes do not change it
  send(n) {
    if (!this.validateAddress(n.recipient)) {
      return { ok: false, retryable: false, channel: this.name, details: 'Неверный формат адреса для канала' };
    }
    const payload = this.format(n);
    // demo error of a message service
    if (Math.random() < AppConfig.getInstance().get('failureRate')) {
      return { ok: false, channel: this.name, details: 'Провайдер временно недоступен' };
    }
    const r = this.transport(n.recipient, payload.title, payload.body);
    return { ok: r.ok, channel: this.name, details: `ID: ${r.providerId}`, cost: this.cost };
  }

  // steps with default behavior (hook methods)
  validateAddress(addr) { return addr.length > 0; }
  format(n) { return { title: n.title, body: n.body }; }
  // abstract step
  transport() { throw new Error('transport() должен быть реализован'); }
}

class EmailChannel extends BaseChannel {
  constructor() { super('Email', '✉️', 1); }
  validateAddress(a) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a); }
  format(n) { return { title: `[${n.priority.toUpperCase()}] ${n.title}`, body: n.body }; }
  transport(to) { return { ok: true, providerId: 'MAIL-' + Math.random().toString(36).slice(2, 9) + '@' + to.split('@')[1] }; }
}

class SmsChannel extends BaseChannel {
  constructor() { super('SMS', '💬', 15); this.adapter = new SmsAdapter(new LegacySmsGateway()); }
  validateAddress(a) { return /^\+?\d{10,12}$/.test(a.replace(/[\s()-]/g, '')); }
  transport(to, t, b) { return this.adapter.deliver(to, t, b); }
}

class PushChannel extends BaseChannel {
  constructor() { super('Push', '🔔', 0); this.adapter = new PushAdapter(new CloudPushService()); }
  transport(to, t, b) { return this.adapter.deliver(to, t, b); }
}

class TelegramChannel extends BaseChannel {
  constructor() { super('Telegram', '✈️', 0); this.adapter = new TelegramAdapter(new TelegramBotApi()); }
  validateAddress(a) { return /^@?\w{3,}$/.test(a) || /^\+?\d{10,12}$/.test(a) || a.includes('@'); }
  transport(to, t, b) { return this.adapter.deliver(to, t, b); }
}

// add channels to the factory (factory method)
ChannelFactory.register('email', () => new EmailChannel());
ChannelFactory.register('sms', () => new SmsChannel());
ChannelFactory.register('push', () => new PushChannel());
ChannelFactory.register('telegram', () => new TelegramChannel());

/* 10. strategy
 * we choose the way to send while the app is running:
 *  - AllChannelsStrategy  - send to all chosen channels
 *  - FailoverStrategy     - one by one, stop after the first success
 *  - CheapestFirstStrategy - like failover, but starts with the cheapest
 */
class AllChannelsStrategy {
  label = 'Во все каналы';
  deliver(n, channels) { return channels.map((c) => c.send(n)); }
}

class FailoverStrategy {
  label = 'Резервирование (до первого успеха)';
  deliver(n, channels) {
    const results = [];
    for (const c of channels) {
      const r = c.send(n);
      results.push(r);
      if (r.ok) break;
    }
    return results;
  }
}

class CheapestFirstStrategy extends FailoverStrategy {
  label = 'Сначала самый дешёвый';
  deliver(n, channels) {
    const costOf = (c) => {
      let x = c;
      while (x && x.cost === undefined) x = x.real || x.wrapped;
      return x ? x.cost : 0;
    };
    return super.deliver(n, [...channels].sort((a, b) => costOf(a) - costOf(b)));
  }
}

class DeliveryStrategyFactory {
  static #map = {
    all: new AllChannelsStrategy(),
    failover: new FailoverStrategy(),
    cheapest: new CheapestFirstStrategy(),
  };
  static get(key) { return DeliveryStrategyFactory.#map[key] || DeliveryStrategyFactory.#map.all; }
  static entries() { return Object.entries(DeliveryStrategyFactory.#map); }
}

/* 11. observer
 * EventBus sends events, history, statistics and toasts
 * listen to them and do not know about each other
 */
class EventBus {
  constructor() { this.listeners = {}; }
  subscribe(event, fn) {
    (this.listeners[event] ||= []).push(fn);
    return () => this.unsubscribe(event, fn);
  }
  unsubscribe(event, fn) {
    this.listeners[event] = (this.listeners[event] || []).filter((f) => f !== fn);
  }
  emit(event, data) {
    (this.listeners[event] || []).forEach((fn) => fn(data));
    (this.listeners['*'] || []).forEach((fn) => fn({ event, ...data }));
  }
}

/* 12. command
 * each user action is an object with execute()/undo()
 * CommandHistory keeps the commands and can undo the last one
 */
class SendNotificationCommand {
  constructor(facade, notification) {
    this.facade = facade;
    this.notification = notification;
  }
  get label() { return `Отправка «${this.notification.title}»`; }
  execute() { return this.facade.send(this.notification); }
  undo() { this.facade.cancel(this.notification); }
}

class CommandHistory {
  constructor(bus) { this.stack = []; this.bus = bus; }
  run(cmd) {
    const result = cmd.execute();
    this.stack.push(cmd);
    this.bus.emit('history:changed', { size: this.stack.length });
    return result;
  }
  undo() {
    const cmd = this.stack.pop();
    if (!cmd) return null;
    cmd.undo();
    this.bus.emit('history:changed', { size: this.stack.length });
    return cmd;
  }
  get size() { return this.stack.length; }
}

/* 13. chain of responsibility
 * a message goes through a chain of checks before sending
 * each check returns an error or passes the message to the next one
 */
class Handler {
  setNext(h) { this.next = h; return h; }
  handle(n) { return this.next ? this.next.handle(n) : null; }
}

class RequiredFieldsHandler extends Handler {
  handle(n) {
    if (!n.recipient) return 'Не указан получатель';
    if (!n.title) return 'Не указан заголовок';
    if (!n.body) return 'Пустой текст сообщения';
    return super.handle(n);
  }
}

class ChannelsSelectedHandler extends Handler {
  handle(n) {
    if (!n.channels.length) return 'Не выбран ни один канал';
    return super.handle(n);
  }
}

class LengthHandler extends Handler {
  handle(n) {
    if (n.body.length > 1000) return 'Сообщение длиннее 1000 символов';
    return super.handle(n);
  }
}

class SpamFilterHandler extends Handler {
  static words = ['казино', 'выигрыш', 'бесплатно!!!', 'кредит без', 'spam'];
  handle(n) {
    const text = (n.title + ' ' + n.body).toLowerCase();
    const bad = SpamFilterHandler.words.find((w) => text.includes(w));
    if (bad) return `Спам-фильтр: запрещённое слово «${bad}»`;
    return super.handle(n);
  }
}

class QuietHoursHandler extends Handler {
  handle(n) {
    const quiet = AppConfig.getInstance().get('quietHours');
    if (quiet && n.priority !== 'high') return 'Тихий режим: разрешены только срочные сообщения';
    return super.handle(n);
  }
}

function buildValidationChain() {
  const head = new RequiredFieldsHandler();
  head.setNext(new ChannelsSelectedHandler())
      .setNext(new LengthHandler())
      .setNext(new SpamFilterHandler())
      .setNext(new QuietHoursHandler());
  return head;
}

/* 14. state
 * life of a message, queue/deliver/fail/cancel work differently
 * in each state, wrong changes are not allowed
 *
 *   draft → queued → delivered → recalled
 *     ↓        ↓
 *  rejected  failed
 */
class NotificationState {
  constructor(ctx) { this.ctx = ctx; }
  get name() { return 'base'; }
  get label() { return ''; }
  queue()   { throw new Error(`Нельзя поставить в очередь из состояния «${this.label}»`); }
  deliver() { throw new Error(`Нельзя доставить из состояния «${this.label}»`); }
  fail()    { throw new Error(`Нельзя перевести в ошибку из «${this.label}»`); }
  cancel()  { throw new Error(`Нельзя отменить из состояния «${this.label}»`); }
}

class DraftState extends NotificationState {
  get name() { return 'draft'; }
  get label() { return 'Черновик'; }
  queue()    { this.ctx.setState(new QueuedState(this.ctx)); }
  fail(r)    { this.ctx.reason = r; this.ctx.setState(new RejectedState(this.ctx)); }
  cancel()   { this.ctx.setState(new RecalledState(this.ctx)); }
}

class QueuedState extends NotificationState {
  get name() { return 'queued'; }
  get label() { return 'В очереди'; }
  deliver()  { this.ctx.setState(new DeliveredState(this.ctx)); }
  fail(r)    { this.ctx.reason = r; this.ctx.setState(new FailedState(this.ctx)); }
}

class DeliveredState extends NotificationState {
  get name() { return 'delivered'; }
  get label() { return 'Доставлено'; }
  cancel()   { this.ctx.setState(new RecalledState(this.ctx)); }
}

class FailedState extends NotificationState {
  get name() { return 'failed'; }
  get label() { return 'Ошибка'; }
  cancel()   { this.ctx.setState(new RecalledState(this.ctx)); }
}

class RejectedState extends NotificationState {
  get name() { return 'rejected'; }
  get label() { return 'Отклонено'; }
  cancel()   { this.ctx.setState(new RecalledState(this.ctx)); }
}

class RecalledState extends NotificationState {
  get name() { return 'recalled'; }
  get label() { return 'Отозвано'; }
}

class NotificationContext {
  constructor(notification) {
    this.notification = notification;
    this.state = new DraftState(this);
    this.history = [this.state.label];
    this.reason = '';
  }
  setState(s) { this.state = s; this.history.push(s.label); }
  queue()     { this.state.queue(); }
  deliver()   { this.state.deliver(); }
  fail(r)     { this.state.fail(r); }
  cancel()    { this.state.cancel(); }
}

/* 15. memento
 * saved copies of the form, the editor (originator) makes a copy,
 * DraftCaretaker keeps it, does not look inside and can restore it
 */
class DraftMemento {
  #state;
  constructor(state) {
    this.#state = JSON.stringify(state);
    this.savedAt = new Date();
  }
  getState() { return JSON.parse(this.#state); }
}

class DraftEditor {
  constructor(readForm, writeForm) { this.readForm = readForm; this.writeForm = writeForm; }
  save() { return new DraftMemento(this.readForm()); }
  restore(m) { this.writeForm(m.getState()); }
}

class DraftCaretaker {
  constructor(max = 5) { this.snapshots = []; this.max = max; }
  push(m) {
    this.snapshots.push(m);
    if (this.snapshots.length > this.max) this.snapshots.shift();
  }
  pop() { return this.snapshots.pop(); }
  get size() { return this.snapshots.length; }
}
