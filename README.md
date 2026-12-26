# Admin Panel — Multi-Channel Notification & Messaging Platform

Учебный проект по дисциплине **«Паттерны проектирования ПО» (SFT6212 Design Patterns)**.

Admin Panel — упрощённая админка магазина (заказы, склады, пользователи) со встроенной платформой
уведомлений: при каждом событии система сама отправляет сообщение через **Email, SMS, Push или Telegram**.
В проекте используются **15 паттернов GoF** из трёх групп: порождающие, структурные и поведенческие.

**Сайт:** https://horshin.github.io/notifyhub/?demo

![Заказы](docs/screenshots/08-orders.png)

## Возможности

**Админка**

- заказы на день: фильтр по складу, интервалу доставки, курьеру, поиск по номеру, имени и телефону;
- карточка заказа: собрать → передать курьеру → доставлен, отмена заказа, отмена последнего действия;
- при смене статуса клиент автоматически получает уведомление по своим каналам;
- три склада в двух городах: остатки, оприходование, перемещение между складами;
- пользователи: клиенты и сотрудники, включение и выключение каналов уведомлений.

**Уведомления**

- отправка уведомления в один или несколько каналов;
- три стратегии доставки: во все каналы / до первого успеха / сначала самый дешёвый;
- шаблоны сообщений с подстановкой переменных;
- проверка перед отправкой: обязательные поля, длина, спам-фильтр, тихий режим;
- повторные попытки, подпись, шифрование и ограничение частоты отправок;
- журнал уведомлений с жизненным циклом (Черновик → В очереди → Доставлено / Ошибка → Отозвано);
- отмена последней отправки (undo) и сохранение черновиков;
- статистика и лента событий в реальном времени;
- настройки (имя отправителя, лимит, вероятность сбоя, тихий режим).

## Запуск

Проект написан на чистом HTML, CSS и JavaScript. Ему не нужны сборка, зависимости и сервер.

1. Скачайте репозиторий (`Code → Download ZIP` или `git clone`).
2. Откройте `index.html` в браузере.

Демо-режим с готовыми примерами: `index.html?demo`.
Онлайн-версия работает через GitHub Pages: https://horshin.github.io/notifyhub/.

## Структура

```
notifyhub/
├── index.html               — разметка (View)
├── css/style.css            — стили
├── js/
│   ├── patterns/
│   │   ├── creational.js    — Singleton, Factory Method, Builder, Prototype
│   │   ├── structural.js    — Adapter, Decorator, Proxy, Facade
│   │   └── behavioral.js    — Template Method, Strategy, Observer, Command,
│   │                          Chain of Responsibility, State, Memento
│   ├── admin/
│   │   ├── model.js         — заказы (State, Command), склады (Factory Method,
│   │   │                      Template Method), уведомления по событиям (Observer)
│   │   └── views.js         — страницы админки
│   ├── data.js              — шаблоны и описания паттернов
│   ├── app.js               — контроллер рассылок
│   └── ui.js                — меню, палитра команд, панель
└── docs/screenshots/        — скриншоты
```

Архитектура слоистая (Layered / MVC): UI (`app.js`) не обращается к каналам напрямую.
Он работает только через `NotificationFacade`, команды (`Command`) и подписки (`Observer`).

## Паттерны

| № | Паттерн | Группа | Класс | Зачем |
|---|---------|--------|-------|-------|
| 1 | Singleton | Порождающий | `AppConfig` | единые настройки для всего приложения |
| 2 | Factory Method | Порождающий | `ChannelFactory`, `DocumentFactory` | создание каналов и складских документов по типу без правки клиентского кода |
| 3 | Builder | Порождающий | `NotificationBuilder` | пошаговая сборка уведомления с необязательными полями |
| 4 | Prototype | Порождающий | `MessageTemplate.clone()` | шаблоны клонируются, оригинал не меняется |
| 5 | Adapter | Структурный | `SmsAdapter`, `PushAdapter`, `TelegramAdapter` | приводят разные API провайдеров к одному `deliver()` |
| 6 | Decorator | Структурный | `RetryDecorator`, `SignatureDecorator`, `EncryptionDecorator` | добавляют поведение каналу без изменения его класса |
| 7 | Proxy | Структурный | `RateLimitProxy` | ограничивает число отправок в минуту |
| 8 | Facade | Структурный | `NotificationFacade` | одна простая точка входа для UI |
| 9 | Template Method | Поведенческий | `BaseChannel.send()`, `WarehouseDocument.post()` | общий алгоритм отправки и проведения документа, шаги переопределяются в подклассах |
| 10 | Strategy | Поведенческий | `AllChannels`, `Failover`, `CheapestFirst` | выбор алгоритма доставки во время работы |
| 11 | Observer | Поведенческий | `EventBus` | смена статуса заказа и проведение документа запускают уведомления; журнал и экраны обновляются |
| 12 | Command | Поведенческий | `SendNotificationCommand`, `OrderActionCommand` | отправка и действие с заказом как объект, отмена (undo) |
| 13 | Chain of Responsibility | Поведенческий | `RequiredFields → Channels → Length → SpamFilter → QuietHours` | цепочка проверок |
| 14 | State | Поведенческий | `NotificationContext`, `OrderContext`, `*State` | жизненный цикл уведомления и заказа, допустимые переходы |
| 15 | Memento | Поведенческий | `DraftEditor`, `DraftMemento`, `DraftCaretaker` | сохранение и восстановление черновиков |

## Как проходит одна отправка

```
Форма → Builder → Command → Facade
          → Chain of Responsibility (валидация) → State: В очереди
          → Strategy → Proxy (лимит) → Decorators (шифрование, подпись, повтор)
          → Template Method (канал) → Adapter (API провайдера)
          → State: Доставлено/Ошибка → Observer (журнал, статистика, тосты)
```

## Как заказ превращается в уведомление

```
Кнопка «Собрать заказ» → OrderService.run() → OrderActionCommand (снимок для undo)
          → OrderContext: State «Новый» → «Собран» (списание со склада)
          → EventBus: order:changed → подписчик → NotificationBuilder + шаблон (Prototype)
          → NotificationFacade.send() → … → SMS / Push клиенту
```

## Скриншоты

| Остатки | Пользователи |
|---|---|
| ![](docs/screenshots/09-stock.png) | ![](docs/screenshots/11-users.png) |

| Новая рассылка | Перемещение |
|---|---|
| ![](docs/screenshots/01-send.png) | ![](docs/screenshots/10-transfers.png) |

| Журнал | Шаблоны |
|---|---|
| ![](docs/screenshots/02-log.png) | ![](docs/screenshots/03-templates.png) |

![Паттерны](docs/screenshots/04-patterns.png)

## Авторы

- Канат Бердикулов
- Ансар Агаз

Дисциплина «Паттерны проектирования ПО» (SFT6212), МУИТ, 2026.
