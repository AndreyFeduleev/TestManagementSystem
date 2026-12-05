# Testfed — Self-Hosted Test Management System (v1.0.0)

Легковесная автономная система управления тестированием (TMS) с веб-интерфейсом для десктопов (Windows/macOS/Linux) и мобильных устройств (iOS/Android/Linux). Работает без обязательных внешних облаков, CDN и сторонних сервисов.

## Документация и релизы

- **[Установка, настройка и эксплуатация](docs/INSTALLATION.md)** — требования, локальный запуск, Docker Compose (SQLite / PostgreSQL), `systemd` + Nginx, все переменные `.env`, бэкапы и troubleshooting.
- **[Руководство пользователя](docs/USER_GUIDE.md)** — проекты, светлая/тёмная тема, глобальный поиск `Cmd+K`, общие шаги (`Shared Steps`), кастомные поля проекта, комментарии к кейсам, публичные ссылки на HTML-отчёты (`/r/:token`), массовые операции и вложенный Drag & Drop, история версий, импорт CSV/XLSX/Markdown/JSON и экспорт, тест-планы (Milestones), сравнение прогонов (Run Diff), назначение исполнителей, прямые ссылки (deep links), дашборд проекта, Runner с горячими клавишами, универсальный CI-приём (`Playwright JSON`, `JUnit XML`, `Allure JSON`, GitHub Actions Pull Sync и Push через `curl`/`uploader.mjs`), Flaky-детектор, уведомления Slack/Telegram/Webhook, вложения, интеграции с YouTrack и Jira, SSO (OIDC/LDAP), ZIP-бэкап с ротацией и RBAC.
- **[REST API & OpenAPI 3.1 (`docs/API.md`)](docs/API.md)** — спецификация `GET /api/v1/openapi.json` и готовые `curl`-примеры для CI (`Playwright`, `JUnit XML`, `Allure JSON`).
- **[Release Notes (`CHANGELOG.md`)](CHANGELOG.md)** — история версий (`v0.1.0` – `v1.0.0`).
- **[Архитектурный план](docs/PLAN.md)** — утверждённая архитектура и этапы развития.

---

## Быстрый старт локально (Solo / Mac, Windows, Linux)

Требования: **Node.js 22+** и **pnpm 10+**.

```bash
pnpm install
pnpm build
pnpm start
```

Откройте в браузере: `http://127.0.0.1:3000`.
По умолчанию запускается режим `AUTH_MODE=single-user` (автоматический вход под `Local Admin`) и локальная база **SQLite** (`./data/tms.db`).

### Доступ с телефона в домашней / офисной Wi-Fi сети
```bash
HOST=0.0.0.0 pnpm start
```
Затем откройте `http://<IP-вашего-компьютера>:3000` в браузере смартфона.

---

## Развёртывание на сервере компании (Docker Compose)

### 1. Профиль SQLite (малая команда, от 512 МБ RAM)
```bash
docker compose up -d --build
```
По умолчанию включён `AUTH_MODE=multi-user`. При первом открытии в браузере появится экран создания первого администратора.

### 2. Профиль PostgreSQL (компания / масштабирование)
```bash
docker compose --profile postgres up -d --build
```
Тот же самый образ автоматически переключается на PostgreSQL через `DATABASE_URL=postgres://...`. При высокой нагрузке можно запускать несколько stateless-реплик `testfed-pg` за Nginx/Caddy (сессии хранятся в БД).

Для корпоративного HTTPS-развёртывания используйте готовый комплект [`docker-compose.prod.yml`](docker-compose.prod.yml) (PostgreSQL 16 + Testfed во внутренней сети + Caddy 2 с автоматическим TLS, шаблон [`.env.prod.example`](.env.prod.example) и [`deploy/Caddyfile`](deploy/Caddyfile)). Подробная инструкция и чек-лист безопасности — в [`docs/INSTALLATION.md`](docs/INSTALLATION.md).

### 3. Запуск без Docker (Node.js + systemd)
1. Выполните `pnpm install && pnpm build`.
2. Скопируйте `.env.example` в `.env`, задайте `AUTH_MODE=multi-user`, `HOST=0.0.0.0`, при необходимости `DATABASE_URL=postgres://...`.
3. Запускайте `node apps/server/dist/index.js` через `systemd`.

---

## Основные переменные окружения

| Переменная | По умолчанию | Описание |
|---|---|---|
| `PORT` | `3000` | Порт HTTP-сервера |
| `HOST` | `127.0.0.1` | Интерфейс (`0.0.0.0` для внешнего/мобильного доступа) |
| `AUTH_MODE` | `single-user` | `single-user` или `multi-user` |
| `DATA_DIR` | `./data` | Папка для SQLite БД и локальных файлов |
| `DATABASE_URL` | *(пусто)* | Пусто = SQLite; `postgres://...` = PostgreSQL |
| `CSV_MAX_MB` | `10` | Максимальный размер CSV для импорта (МБ) |
| `ATTACHMENT_MAX_MB` | `5` | Максимальный размер одного вложения (МБ) |
| `ENCRYPTION_KEY` | *(авто)* | Мастер-ключ для токенов интеграций (`AES-256-GCM`) |
| `INTEGRATION_ALLOWED_HOSTS` | *(пусто)* | Белый список хостов через запятую для YouTrack/Jira |
| `COOKIE_SECURE` | `false` | Включить `true` за HTTPS reverse-proxy |
| `SESSION_TTL_HOURS` | `168` | Время жизни сессии (часы) |
| `APP_BASE_URL` | *(пусто)* | Публичный URL сервиса для deep links в багах, уведомлениях и письмах |
| `BACKUP_DIR` | `${DATA_DIR}/backups` | Каталог для автоматических и ротируемых ZIP-бэкапов |
| `BACKUP_SCHEDULE_HOURS` | `0` | Интервал фоновых автобэкапов в часах (`0` = отключено; в prod `24`) |
| `BACKUP_RETENTION_COUNT` | `14` | Сколько последних ZIP-архивов хранить при ротации |

---

## Роли RBAC (`multi-user`)
- **`admin`**: полный доступ — управление пользователями, приглашения, журнал аудита, интеграции, проекты, библиотека, прогоны.
- **`lead`**: управление проектами (создание, клонирование, редактирование, удаление), настройка доступа `viewer`, интеграции YouTrack/Jira, очистка корзины (`/purge`), библиотека, прогоны.
- **`tester`**: видит и редактирует проекты, создаёт/правит/копирует кейсы и чек-листы, импортирует CSV/XLSX/JSON, проходит прогоны (без прав на создание/клонирование/удаление проектов).
- **`viewer`**: изолирован только на назначенных ему проектах; режим чтения, экспорта и локального прохождения в Runner (песочница без записи в БД).

---

## Проверка и нагрузочный тест
```bash
pnpm typecheck
pnpm test
pnpm test:e2e    # функциональные браузерные E2E-тесты Playwright
pnpm test:visual # эталонные скриншотные тесты Playwright (Desktop / Tablet / Mobile × Light / Dark)
pnpm benchmark   # генерация 5 000 кейсов/чек-листов, замер поиска, экспорта CSV и RAM
```
