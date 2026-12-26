# OpenRuAI

Лёгкий сплит-туннель для Windows на базе **sing-box**. OpenRuAI направляет через вашу подписку только ИИ-сервисы, YouTube, Discord, WhatsApp и Telegram, а игры и остальной трафик оставляет напрямую — без дополнительной задержки и потери пинга.

![Windows](https://img.shields.io/badge/Windows-10%2F11%20x64-0078D4)
![Electron](https://img.shields.io/badge/Electron-45-47848F)
![License](https://img.shields.io/badge/license-MIT-green)

## Возможности

- **Управление в одну кнопку** — компактный виджет, системный трей и понятный статус соединения.
- **Точечная маршрутизация** — через туннель проходят только выбранные домены и процессы; весь остальной трафик использует `DIRECT`.
- **Подписки Happ / VLESS / Trojan** — поддержка Base64 и Happ/Xray JSON, TLS/Reality, WebSocket и gRPC.
- **Автоматический выбор сервера** — проверка узлов подписки и переключение при сбоях.
- **Discord и WhatsApp** — маршрутизация TCP/UDP процессов `Discord.exe` и `WhatsApp.exe` для звонков и демонстрации экрана при поддержке UDP вашим сервером.
- **Автоматизация** — включение туннеля при запуске `Code.exe`, `Discord.exe`, `Cursor.exe` и других выбранных приложений, отключение после их закрытия.
- **Локальные данные** — хранение в `%APPDATA%\OpenRuAI` или полностью в переносной папке `Data`: настройки, кэш, логи и Chromium-профиль.
- **Безопасное завершение** — остановка `sing-box` и восстановление маршрутов при выходе.

## Установка

1. Скачайте **OpenRuAI Setup.exe** из раздела [Releases](../../releases/latest).
2. Запустите установщик и подтвердите права администратора через UAC — они нужны для TUN-адаптера.
3. Выберите хранение настроек: стандартно в AppData или в папке `Data` рядом с приложением. При выборе портативного режима существующие настройки автоматически копируются из AppData.
4. При первом запуске вставьте ссылку на вашу подписку Happ и нажмите **«Сохранить и начать»**.
5. Включите туннель главной кнопкой.

Требуется **Windows 10/11 x64**. Node.js и дополнительные компоненты для установленной версии не нужны. Предустановленной подписки нет.

## Важно об автозапуске по процессам и проверке серверов

При активации туннеля OpenRuAI тестирует доступность и задержку всех серверов из подписки для выбора оптимального узла. В зависимости от размера списка серверов и качества связи этот процесс может занимать **1 минуту и более**, и всё это время трафик запускаемого приложения идёт напрямую с вашего реального IP-адреса.

**Не используйте автозапуск по процессу для сервисов со строгой антифрод-системой (Claude, ChatGPT, Gemini и др.).** Пока идёт подбор сервера, браузер или клиент успеют отправить запросы из неподдерживаемого региона, что может привести к ошибке доступа или блокировке аккаунта.

Для работы с такими платформами включайте туннель заранее и дождитесь подключения перед открытием программы либо держите туннель активным в фоне постоянно.

## Сборка из исходников

Требуются Windows, Node.js 22+ и Git.

```bash
git clone https://github.com/Topax558/OpenRuAI.git
cd OpenRuAI
npm install
npm run build
```

Официальные **sing-box 1.14.11** и **Wintun 0.14.1** для Windows x64 уже включены в репозиторий. Дополнительно скачивать сетевые компоненты не нужно.

Создание установщика:

```bash
npm run dist
```

Готовый файл появится в `release/OpenRuAI Setup 16.3.0.exe`.

Для разработки используйте `npm run dev`. Для работы TUN терминал или приложение должны быть запущены от имени администратора.

## Структура

```text
OpenRuAI/
├── resources/
│   ├── icon.png / icon.ico
│   └── bin/                    # sing-box, Wintun и их лицензии
├── src/
│   ├── main/                   # sing-box, подписки, маршруты и автоматизация
│   ├── preload/                # безопасный IPC API
│   ├── renderer/               # React-интерфейс
│   └── shared/                 # общие типы и списки маршрутов
├── electron-builder.yml
├── electron.vite.config.ts
├── package.json
├── LICENSE
└── README.md
```

## Поддержать проект

Если OpenRuAI оказался полезен, вы можете [поддержать автора через DonationAlerts](https://www.donationalerts.com/r/topax558).

## Disclaimer

Инструмент предназначен исключительно для оптимизации сетевой маршрутизации и тестирования соединений. Пользователь отвечает за выбор подписки, соблюдение условий её провайдера и применимых правил использования сетевых сервисов.

## English

**OpenRuAI** is a lightweight Windows split-tunneling widget powered by sing-box. It routes selected AI services, YouTube, Discord, WhatsApp and Telegram through your Happ/VLESS/Trojan subscription while keeping games and other traffic direct.

Download the installer from **Releases**, paste your subscription URL, and toggle the connection. To build from source, run `npm install` and `npm run dist`.

[Support the project via DonationAlerts](https://www.donationalerts.com/r/topax558).

Licensed under the [MIT License](LICENSE).
