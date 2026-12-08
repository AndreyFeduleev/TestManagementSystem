# 1. Текущий технический стек продукта Testfed

Документ описывает актуальную архитектуру, версии зависимостей, контуры безопасности, хранения данных и тестирования **Testfed** по состоянию на **08.12.2026**.

---

## 1. Архитектура и монорепозиторий

Testfed построен как TypeScript-монорепозиторий под управлением **`pnpm`** workspaces с разделением на 3 пакета:
- `packages/shared` (`@testfed/shared`) — общие типы, роли/права RBAC, схемы валидации **Zod** и доменные вычисления (`computeChecklistStatus`).
- `apps/server` (`@testfed/server`) — REST API сервер, бизнес-логика, миграции БД, адаптеры трекеров и CI, раздача собранного фронтенда.
- `apps/web` (`@testfed/web`) — SPA-интерфейс (Single Page Application) с lazy-загрузкой страниц.

---

## 2. Среда выполнения и язык

| Компонент | Версия / Конфигурация | Назначение |
| --- | --- | --- |
| **Node.js** | **26 LTS** (`v26.14.0`, `.nvmrc`, `"engines": { "node": ">=26.0.0" }`) | Единый runtime для dev, prod, Docker и CI |
| **TypeScript** | **`6.0.3`** (`^6.0.3` во всех пакетах) | Строгая типизация (`strict: true`) |
| **pnpm** | **`10.12.4`** | Менеджер пакетов и workspace-сборка |

---

## 3. Backend (`apps/server`)

| Технология | Версия | Назначение |
| --- | --- | --- |
| **Fastify** | `^5.2.2` | HTTP-сервер, маршрутизация, валидация и сериализация |
| **Kysely** | `^0.27.6` | Типобезопасный SQL query builder и система миграций (13 миграций `001`–`013`) |
| **Zod** | `^3.24.2` | Единая валидация входных payload'ов и OpenAPI-схем |
| **@fastify/cookie** | `^11.0.2` | `httpOnly` сессионные cookies и подписанные OIDC-транзакции |
| **@fastify/helmet** | `^13.0.1` | Заголовки безопасности (CSP, HSTS, `X-Frame-Options`, `nosniff`) |
| **@fastify/rate-limit** | `^10.2.2` | Глобальный rate-limit (`RATE_LIMIT_MAX=300/мин`) + `LoginLockoutGuard` от brute-force |
| **@fastify/static** | `^8.1.0` | Раздача production-сборки фронтенда (`apps/web/dist`) |
| **exceljs** | `^4.4.0` | Экспорт и импорт Excel (`.xlsx`) с защитой от formula injection |
| **ldapts** | `^9.3.6` | Корпоративная авторизация по LDAP / Active Directory (RFC 4515 escaping) |
| **OpenAPI 3.1** | Встроенный (`/api/v1/openapi.json`) | Живая спецификация REST API |
| **Криптография и почта** | Нативный `node:crypto` + встроенный SMTP-клиент | Шифрование токенов YouTrack/Jira (AES-256-GCM), OIDC (PKCE + JWKS RS256/PS256/ES256), SMTPS/STARTTLS без внешних зависимостей |

---

## 4. База данных и хранение файлов

### Основная production-БД: SQLite (`better-sqlite3@^13.2.0`)
Для команд до ~50 человек SQLite используется по умолчанию в production как максимально простое, быстрое и дешёвое решение без отдельного сервера БД:
- **Production PRAGMA** ([`connection.ts`](../../apps/server/src/db/connection.ts)):
  - `foreign_keys = ON`
  - `busy_timeout = 10000` (10 с ожидания блокировки при конкурентной записи)
  - `journal_mode = WAL` (Write-Ahead Logging — неблокирующее чтение при записи)
  - `synchronous = NORMAL`
  - `cache_size = -64000` (64 МБ страничного кэша)
  - `mmap_size = 268435456` (256 МБ memory-mapped I/O)
  - `temp_store = MEMORY` + `PRAGMA optimize` при корректном завершении работы.
- **Резервное копирование:** горячий консистентный снимок через `better-sqlite3` `.backup()` в ZIP-архив вместе с `uploads/` и `manifest.json` (из UI, CLI `pnpm backup -- --rotate` и по расписанию `BACKUP_SCHEDULE_HOURS=24`, хранение 14 копий).

### Запасной вариант масштабирования: PostgreSQL 16 (`pg@^8.14.1`)
- Полная поддержка PostgreSQL сохранена в Kysely-слое, миграциях и `backupService.ts` (`pg_dump`).
- При росте команды >50 человек переключение выполняется конфигурацией (`DATABASE_URL=postgres://...` и профиль `docker-compose.prod.yml --profile postgres`) без переписывания кода.

### Файловое хранилище (`LocalDiskStorage`)
- Вложения к кейсам, ручным прогонам и скриншоты падений из CI сохраняются в `DATA_DIR/uploads` с белым списком MIME-типов (блокировка SVG/HTML от XSS).

---

## 5. Frontend (`apps/web`)

| Технология | Версия | Назначение |
| --- | --- | --- |
| **React & React DOM** | `^19.3.1` | UI-фреймворк с code-splitting (`React.lazy` + `Suspense`) |
| **Vite** | `^8.4.1` (Rolldown, `@vitejs/plugin-react@^6.3.1`) | Сборка production-бандла (~300–490 мс) и dev-сервер |
| **Tailwind CSS** | `^4.3.5` (`@tailwindcss/vite`) | Утилитарная стилизация с поддержкой `.dark` и CSS-переменных |
| **Radix UI** | `dialog@^1.3.1`, `dropdown-menu@^2.2.1`, `select@^2.4.1` | Доступные модальные окна, выпадающие списки, меню и drawer-панели |
| **lucide-react** | `^0.475.0` | Векторные иконки |
| **Дизайн-система** | **Apple Liquid Glass** (приглушённые CSS-токены) | Светлая (`#F2F4F7` / `#3B68B8`) и Тёмная (`#0D1017` / `#4F80D1`) темы, frosted-glass шапка, адаптация под Desktop, Tablet (`768px`) и Mobile (`390px`), RU/EN локализация |

---

## 6. Интеграции, тестирование и эксплуатация

- **Баг-трекеры:** **YouTrack** (Bearer / Permanent Token) и **Jira** (Cloud Basic / Server PAT) — создание багов в 1 клик (с обязательными полями), поиск тикетов для ре-теста, двусторонняя синхронизация статусов.
- **CI/CD и авто-тесты:** приём отчётов **Playwright JSON**, **JUnit XML** (Pytest, Jest, Vitest, Cypress, Go, Java) и **Allure JSON**; Pull-синхронизация **GitHub Actions** (работает даже при локальном запуске); автономный `uploader.mjs`; уведомления в **Slack**, **Telegram** и **Webhook**.
- **Автотесты и нагрузка:**
  - **Vitest `^5.1.2`**: 32 серверных тестовых файла (**88 тестов**) + **5 веб-тестов** (`pnpm test`).
  - **Playwright `^1.65.2`**: **12 сквозных браузерных E2E-тестов** (`pnpm test:e2e`) + **44 визуальных snapshot-теста** (`pnpm test:visual`).
  - **Встроенный нагрузочный тест (`pnpm loadtest` на SQLite / Node 26):**
    - Single User: **847.7 RPS**, `p95 = 1.7 ms`, **0 ошибок**.
    - Команда из 5 человек (параллельные чтение, запись, CI ingest, вложения, отчёты): **132.8 RPS**, `p95 = 11.3 ms`, **0 ошибок** (`SQLITE_BUSY = 0`), память RSS **286.9 MB**.
- **Контейнеризация и CI:** multi-stage [`Dockerfile`](../../Dockerfile) на `node:26-bookworm-slim`, [`docker-compose.prod.yml`](../../docker-compose.prod.yml) (SQLite по умолчанию + Caddy 2 HTTPS + `mem_limit: 1536m` + опциональный профиль `postgres`), GitHub Actions CI ([`ci.yml`](../../.github/workflows/ci.yml)) и multi-arch публикация в GHCR ([`release.yml`](../../.github/workflows/release.yml)).
