/* =========================================================================
 *  СТРУКТУРНЫЕ ПАТТЕРНЫ (Structural)
 *  Adapter, Decorator, Proxy, Facade
 * ========================================================================= */

/* ---------- 5. ADAPTER --------------------------------------------------
 * «Сторонние» API провайдеров имеют свои несовместимые интерфейсы.
 * Адаптеры приводят их к единому интерфейсу deliver(to, title, body).
 */

// Сторонний SMS-шлюз (интерфейс менять нельзя)
class LegacySmsGateway {
  transmitSMS(phoneNumber, text) {
    return { status_code: 200, msg_id: 'SMS' + Math.floor(Math.random() * 1e6), chars: text.length };
  }
}

// Сторонний Push-сервис (интерфейс менять нельзя)
class CloudPushService {
  push(payload) {
    return { ok: true, ticket: 'PUSH-' + Math.random().toString(36).slice(2, 8), device: payload.token };
  }
}

// Сторонний сервис мессенджера
class TelegramBotApi {
  sendMessage(chatId, markdown) {
    return { ok: true, result: { message_id: Math.floor(Math.random() * 99999), chat: { id: chatId } } };
  }
}

class SmsAdapter {
  constructor(gateway) { this.gateway = gateway; }
  deliver(to, title, body) {
    const r = this.gateway.transmitSMS(to, `${title}: ${body}`.slice(0, 160));
    return { ok: r.status_code === 200, providerId: r.msg_id };
  }
}

class PushAdapter {
  constructor(service) { this.service = service; }
  deliver(to, title, body) {
    const r = this.service.push({ token: to, notification: { title, body } });
    return { ok: r.ok, providerId: r.ticket };
  }
}

class TelegramAdapter {
  constructor(api) { this.api = api; }
  deliver(to, title, body) {
    const r = this.api.sendMessage(to, `*${title}*\n${body}`);
    return { ok: r.ok, providerId: 'TG-' + r.result.message_id };
  }
}

/* ---------- 6. DECORATOR ------------------------------------------------
 * Динамически добавляем каналу новое поведение, не меняя его класс:
 * подпись, шифрование, повторные попытки. Декораторы можно комбинировать.
 */
class ChannelDecorator {
  constructor(channel) { this.wrapped = channel; }
  get name() { return this.wrapped.name; }
  get icon() { return this.wrapped.icon; }
  get decorations() { return this.wrapped.decorations || []; }
  send(n) { return this.wrapped.send(n); }
}

class SignatureDecorator extends ChannelDecorator {
  get decorations() { return [...super.decorations, 'подпись']; }
  send(n) {
    const sender = AppConfig.getInstance().get('senderName');
    const signed = Object.assign(Object.create(Object.getPrototypeOf(n)), n, { body: `${n.body}\n— ${sender}` });
    return this.wrapped.send(signed);
  }
}

class EncryptionDecorator extends ChannelDecorator {
  get decorations() { return [...super.decorations, 'шифрование']; }
  send(n) {
    const enc = Object.assign(Object.create(Object.getPrototypeOf(n)), n, { body: btoa(unescape(encodeURIComponent(n.body))) });
    const res = this.wrapped.send(enc);
    res.details = (res.details || '') + ' [base64]';
    return res;
  }
}

class RetryDecorator extends ChannelDecorator {
  constructor(channel, attempts = 3) { super(channel); this.attempts = attempts; }
  get decorations() { return [...super.decorations, `повтор×${this.attempts}`]; }
  send(n) {
    let res;
    for (let i = 1; i <= this.attempts; i++) {
      res = this.wrapped.send(n);
      res.attempt = i;
      if (res.ok || res.retryable === false) break;
    }
    return res;
  }
}

/* ---------- 7. PROXY ----------------------------------------------------
 * RateLimitProxy контролирует доступ к реальному каналу:
 * не более N отправок в минуту на канал (защита от спама и перерасхода).
 */
class RateLimitProxy {
  constructor(channel) {
    this.real = channel;
    this.timestamps = [];
  }
  get name() { return this.real.name; }
  get icon() { return this.real.icon; }
  get decorations() { return [...(this.real.decorations || []), 'лимит']; }
  send(n) {
    const limit = AppConfig.getInstance().get('rateLimitPerMinute');
    const now = Date.now();
    this.timestamps = this.timestamps.filter((t) => now - t < 60_000);
    if (this.timestamps.length >= limit) {
      return { ok: false, channel: this.name, details: `Proxy: превышен лимит ${limit}/мин` };
    }
    this.timestamps.push(now);
    return this.real.send(n);
  }
}

/* ---------- 8. FACADE ---------------------------------------------------
 * NotificationFacade — единая простая точка входа для UI.
 * Внутри: валидация (Chain), выбор стратегии (Strategy), каналы
 * (Factory + Decorator + Proxy), смена состояний (State), события (Observer).
 */
class NotificationFacade {
  constructor(bus) {
    this.bus = bus;
    this.validator = buildValidationChain();
    this.channels = {};
    for (const type of ChannelFactory.types()) {
      // Factory Method создаёт канал, затем оборачиваем Decorator'ами и Proxy
      let ch = ChannelFactory.create(type);
      ch = new RetryDecorator(ch, 3);
      ch = new SignatureDecorator(ch);
      if (type === 'email') ch = new EncryptionDecorator(ch);
      this.channels[type] = new RateLimitProxy(ch);
    }
  }

  send(notification) {
    const error = this.validator.handle(notification);
    if (error) {
      notification.lifecycle.fail(error);
      this.bus.emit('notification:rejected', { notification, error });
      return notification;
    }
    notification.lifecycle.queue();
    this.bus.emit('notification:queued', { notification });

    const strategy = DeliveryStrategyFactory.get(notification.strategy);
    const channels = notification.channels.map((c) => this.channels[c]);
    notification.results = strategy.deliver(notification, channels);

    if (notification.results.some((r) => r.ok)) notification.lifecycle.deliver();
    else notification.lifecycle.fail('Ни один канал не доставил сообщение');

    this.bus.emit('notification:processed', { notification });
    return notification;
  }

  cancel(notification) {
    notification.lifecycle.cancel();
    this.bus.emit('notification:cancelled', { notification });
  }
}
