/* Справочные данные: шаблоны-прототипы и описание паттернов для вкладки «Паттерны» */

const DEFAULT_TEMPLATES = [
  ['order', new MessageTemplate('Заказ отправлен', 'Заказ {order} отправлен', 'Здравствуйте, {name}! Ваш заказ {order} передан в службу доставки.', ['email', 'sms'])],
  ['code', new MessageTemplate('Код подтверждения', 'Код входа', '{name}, ваш код подтверждения: {code}. Никому его не сообщайте.', ['sms'], 'high')],
  ['news', new MessageTemplate('Новости', 'Новое в NotifyHub', 'Привет, {name}! Мы добавили Telegram-канал и стратегию Failover.', ['email', 'push', 'telegram'], 'low')],
  ['alert', new MessageTemplate('Авария сервера', 'Сервер {server} недоступен', 'Внимание! Сервер {server} не отвечает. Дежурный: {name}.', ['sms', 'push', 'telegram'], 'high')],
];

const TEMPLATE_VARS = { name: 'Айдар', order: '#10245', code: '482913', server: 'api-01' };

const PATTERNS = [
  // Порождающие
  { group: 'Порождающий', name: 'Singleton', cls: 'AppConfig', file: 'creational.js',
    why: 'Настройки должны существовать в одном экземпляре и быть доступны всем модулям (лимиты, имя отправителя, тихий режим).' },
  { group: 'Порождающий', name: 'Factory Method', cls: 'ChannelFactory, DocumentFactory', file: 'creational.js, admin/model.js',
    why: 'Создание каналов и складских документов (оприходование, перемещение) по строковому типу. Новый тип добавляется регистрацией в фабрике, клиентский код не меняется (OCP).' },
  { group: 'Порождающий', name: 'Builder', cls: 'NotificationBuilder', file: 'creational.js',
    why: 'У уведомления много полей, часть из них необязательна. Builder собирает объект пошагово и читаемо.' },
  { group: 'Порождающий', name: 'Prototype', cls: 'MessageTemplate.clone()', file: 'creational.js',
    why: 'Шаблоны сообщений (в том числе «Заказ собран», «Заказ в пути») клонируются, и данные заказа подставляются в копию, поэтому оригинал не портится.' },
  // Структурные
  { group: 'Структурный', name: 'Adapter', cls: 'SmsAdapter, PushAdapter, TelegramAdapter', file: 'structural.js',
    why: 'У внешних провайдеров (LegacySmsGateway, CloudPushService, TelegramBotApi) несовместимые API. Адаптеры приводят их к одному методу deliver().' },
  { group: 'Структурный', name: 'Decorator', cls: 'RetryDecorator, SignatureDecorator, EncryptionDecorator', file: 'structural.js',
    why: 'Повторы, подпись и шифрование добавляются каналу «обёртками» без изменения его класса и комбинируются в любом порядке.' },
  { group: 'Структурный', name: 'Proxy', cls: 'RateLimitProxy', file: 'structural.js',
    why: 'Контролирует доступ к каналу: не больше N отправок в минуту. Клиент работает с прокси как с обычным каналом.' },
  { group: 'Структурный', name: 'Facade', cls: 'NotificationFacade', file: 'structural.js',
    why: 'UI вызывает один метод send(), а фасад скрывает валидацию, стратегии, каналы, состояния и события.' },
  // Поведенческие
  { group: 'Поведенческий', name: 'Template Method', cls: 'BaseChannel.send(), WarehouseDocument.post()', file: 'behavioral.js, admin/model.js',
    why: 'Алгоритм отправки одинаков: проверка адреса → формат → транспорт. Проведение документа тоже: проверка → изменение остатков. Подклассы переопределяют только шаги.' },
  { group: 'Поведенческий', name: 'Strategy', cls: 'AllChannels / Failover / CheapestFirst', file: 'behavioral.js',
    why: 'Способ доставки выбирается во время выполнения: во все каналы, до первого успеха или от самого дешёвого.' },
  { group: 'Поведенческий', name: 'Observer', cls: 'EventBus', file: 'behavioral.js',
    why: 'Журнал, статистика и экраны подписаны на события. Смена статуса заказа (order:changed) и проведение документа (stock:posted) автоматически запускают отправку уведомления.' },
  { group: 'Поведенческий', name: 'Command', cls: 'SendNotificationCommand, OrderActionCommand', file: 'behavioral.js, admin/model.js',
    why: 'Отправка уведомления и действия с заказом оформлены объектами с execute()/undo(). История команд позволяет отменить последнее действие (вернуть статус и остатки).' },
  { group: 'Поведенческий', name: 'Chain of Responsibility', cls: 'RequiredFields → Channels → Length → SpamFilter → QuietHours', file: 'behavioral.js',
    why: 'Проверки выстроены в цепочку. Проверку легко добавить или убрать, не трогая остальные.' },
  { group: 'Поведенческий', name: 'State', cls: 'NotificationContext, OrderContext + *State', file: 'behavioral.js, admin/model.js',
    why: 'Жизненный цикл уведомления и заказа (Новый → Собран → В пути → Доставлен / Отменён). Каждое состояние само решает, какие переходы разрешены.' },
  { group: 'Поведенческий', name: 'Memento', cls: 'DraftEditor, DraftMemento, DraftCaretaker', file: 'behavioral.js',
    why: 'Сохранение и восстановление черновиков формы без раскрытия их внутреннего устройства (приватное поле #state).' },
];
