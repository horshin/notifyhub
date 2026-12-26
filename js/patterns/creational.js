/*
 *  creational patterns
 *  singleton, factory method, builder, prototype
 */

/* 1. singleton
 * AppConfig - the only settings object in the app
 * all parts get the same object with AppConfig.getInstance()
 */
class AppConfig {
  static #instance = null;

  constructor() {
    if (AppConfig.#instance) {
      throw new Error('Используйте AppConfig.getInstance()');
    }
    const saved = JSON.parse(localStorage.getItem('nh_config') || '{}');
    this.settings = Object.assign(
      {
        senderName: 'Admin Panel',
        rateLimitPerMinute: 5,      // for proxy
        quietHours: false,          // for chain of responsibility
        failureRate: 0.15,          // chance of a service error (demo)
      },
      saved
    );
  }

  static getInstance() {
    if (!AppConfig.#instance) AppConfig.#instance = new AppConfig();
    return AppConfig.#instance;
  }

  get(key) { return this.settings[key]; }

  set(key, value) {
    this.settings[key] = value;
    localStorage.setItem('nh_config', JSON.stringify(this.settings));
  }
}

/* 2. factory method
 * ChannelFactory.create(type) hides the class of the channel
 * to add a new channel, we register it in the factory,
 * the old code does not change (open/closed principle)
 * channel classes are in behavioral.js (template method)
 */
class ChannelFactory {
  static #registry = {};

  static register(type, creator) {
    ChannelFactory.#registry[type] = creator;
  }

  static create(type) {
    const creator = ChannelFactory.#registry[type];
    if (!creator) throw new Error(`Неизвестный канал: ${type}`);
    return creator();
  }

  static types() { return Object.keys(ChannelFactory.#registry); }
}

/* 3. builder
 * NotificationItem has many optional fields, builder helps us
 * make the object step by step:
 *   new NotificationBuilder().to('a@b.kz').title('hi').via('email').build()
 */
class NotificationItem {
  constructor(b) {
    this.id = b.id;
    this.recipient = b.recipient;
    this.title = b.title;
    this.body = b.body;
    this.channels = b.channels;
    this.priority = b.priority;
    this.strategy = b.strategy;
    this.createdAt = b.createdAt;
    this.results = [];
    this.lifecycle = new NotificationContext(this); // state
  }
}

class NotificationBuilder {
  constructor() {
    this._d = {
      id: 'N-' + Date.now().toString(36).toUpperCase() + '-' + Math.floor(Math.random() * 1000),
      recipient: '',
      title: '',
      body: '',
      channels: [],
      priority: 'normal',
      strategy: 'all',
      createdAt: new Date(),
    };
  }
  to(recipient)   { this._d.recipient = recipient.trim(); return this; }
  title(text)     { this._d.title = text.trim(); return this; }
  body(text)      { this._d.body = text.trim(); return this; }
  via(...chs)     { this._d.channels.push(...chs); return this; }
  priority(p)     { this._d.priority = p; return this; }
  strategy(s)     { this._d.strategy = s; return this; }
  build()         { return new NotificationItem(this._d); }
}

/* 4. prototype
 * message templates are prototypes, the user does not write
 * a message from zero, we copy a template and add the data
 */
class MessageTemplate {
  constructor(name, title, body, channels, priority = 'normal') {
    this.name = name;
    this.title = title;
    this.body = body;
    this.channels = channels;
    this.priority = priority;
  }

  clone() {
    // full copy - changes in the copy do not change the original
    return new MessageTemplate(this.name, this.title, this.body, [...this.channels], this.priority);
  }

  fill(vars) {
    const replace = (s) => s.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`);
    this.title = replace(this.title);
    this.body = replace(this.body);
    return this;
  }
}

class TemplateRegistry {
  constructor() {
    this.prototypes = new Map();
  }
  add(id, tpl) { this.prototypes.set(id, tpl); }
  get(id)      { return this.prototypes.get(id)?.clone(); } // always return a copy
  list()       { return [...this.prototypes.entries()]; }
}
