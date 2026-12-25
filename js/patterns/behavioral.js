/*
 *  поведенческие паттерны (behavioral)
 *  template method, strategy, observer, command, chain of responsibility,
 *  state, memento
 */

/* 9. template method
 * BaseChannel.send() задает фиксированный алгоритм отправки:
 *   validateAddress → format → transport → результат
 * подклассы переопределяют только отдельные шаги
 */
class BaseChannel {
  constructor(name, icon, cost) {
    this.name = name;
    this.icon = icon;
    this.cost = cost; // условная стоимость отправки, тенге (для strategy)
  }

  // шаблонный метод - не переопределяется
  send(n) {
    if (!this.validateAddress(n.recipient)) {
      return { ok: false, retryable: false, channel: this.name, details: 'Неверный формат адреса для канала' };
    }
    const payload = this.format(n);
    // имитация сбоя внешнего провайдера
    if (Math.random() < AppConfig.getInstance().get('failureRate')) {
      return { ok: false, channel: this.name, details: 'Провайдер временно недоступен' };
    }
    const r = this.transport(n.recipient, payload.title, payload.body);
    return { ok: r.ok, channel: this.name, details: `ID: ${r.providerId}`, cost: this.cost };
  }

  // «шаги» с поведением по умолчанию (hook-методы)
  validateAddress(addr) { return addr.length > 0; }
  format(n) { return { title: n.title, body: n.body }; }
  // абстрактный шаг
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

// регистрация каналов в фабрике (factory method)
ChannelFactory.register('email', () => new EmailChannel());
ChannelFactory.register('sms', () => new SmsChannel());
ChannelFactory.register('push', () => new PushChannel());
ChannelFactory.register('telegram', () => new TelegramChannel());

/* 10. strategy
 * алгоритм доставки выбирается во время выполнения:
 *  - AllChannelsStrategy  - отправить во все выбранные каналы
 *  - FailoverStrategy     - по очереди, до первого успеха
 *  - CheapestFirstStrategy - как failover, но начиная с самого дешевого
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
 * EventBus - издатель, а журнал, статистика и всплывающие уведомления -
 * подписчики, которые ничего не знают друг о друге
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
 * каждое действие пользователя - объект-команда с execute()/undo()
 * CommandHistory хранит историю и позволяет отменить последнее действие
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
 * перед отправкой уведомление проходит цепочку проверок
 * каждый обработчик либо возвращает ошибку, либо передает дальше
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
 * жизненный цикл уведомления, поведение методов queue/deliver/fail/cancel
 * зависит от текущего состояния; недопустимые переходы запрещены
 *
 *   черновик → в очереди → доставлено → отозвано
 *        ↓          ↓
 *    отклонено   ошибка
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
 * снимки черновика формы, редактор (originator) создает снимок,
 * DraftCaretaker хранит их, не заглядывая внутрь, и может восстановить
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
