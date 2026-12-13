# Презентация проекта Testfed (для годового отчёта)

Краткая выжимка на **3 слайда** для всей команды (разработчики, QA, менеджмент и руководство).

---

## Слайд 1. Testfed — автономная система управления тестированием (TMS)

**Проблема:** облачные TMS-платформы требуют регулярных подписок, зависят от внешнего интернета/CDN и усложняют интеграцию с внутренними контурами.

**Решение:** **Testfed** — лёгкая self-hosted TMS с веб-интерфейсом для десктопа и мобильных устройств, которая разворачивается на сервере компании за несколько минут.

**Бизнес-польза:**
- **Независимость и безопасность:** все данные, вложения и бэкапы хранятся внутри контура компании (SQLite или PostgreSQL + автоматический ZIP-бэкап с ротацией).
- **Быстрый старт и низкий порог входа:** запуск одной командой через Docker Compose (`512 МБ RAM` для SQLite) или Node.js, без обязательных внешних сервисов.
- **Прозрачность качества:** единое окно для ручного и автотестирования с публичными HTML-отчётами по ссылке (`/r/:token`).

---

## Слайд 2. Ключевые возможности: от тест-кейсов до CI/CD

- **Управление тестами:** иерархия папок (Drag & Drop), общие шаги (`Shared Steps`), кастомные поля, история версий, импорт/экспорт (CSV, XLSX, Markdown, JSON) и глобальный поиск `Cmd+K`.
- **Выполнение и Runner:** удобный интерфейс прогона с горячими клавишами, назначением исполнителей, вложениями и мобильной адаптацией.
- **Тест-планы и аналитика:** Milestones (тест-планы), сравнение прогонов (`Run Diff`), автоматический **Flaky-детектор** нестабильных тестов и дашборд проекта.
- **Интеграции и автоматизация:**
  - Приём результатов из CI/CD: `Playwright JSON`, `JUnit XML`, `Allure JSON`, GitHub Actions.
  - Интеграции с **Jira** и **YouTrack**, уведомления в **Slack / Telegram / Webhook**.
  - Корпоративная безопасность: **RBAC**, **SSO (OIDC / LDAP)**, шифрование токенов интеграций (`AES-256-GCM`).

---

## Слайд 3. Итоги и эффекты для команды

**Что дало внедрение:**
- **Единый источник правды** по статусу релизов и покрытию тестами для QA, разработчиков и руководителей.
- **Сокращение рутины:** автоприём прогонов из CI и быстрый разбор падений через Run Diff и Flaky-детектор.
- **Готовность к масштабированию:** от локального режима `single-user` до отказоустойчивого кластера за Nginx/Caddy с PostgreSQL и автоматическим TLS.

---

## Скриншоты интерфейса (Desktop и Mobile)

Все скриншоты сохранены в папке [`docs/presentation/screenshots/`](screenshots/):

| Экран | Desktop (Light) | Desktop (Dark) | Mobile (Light) | Mobile (Dark) |
|---|---|---|---|---|
| **Список проектов (старт)** | [00-projects-desktop-light.png](screenshots/00-projects-desktop-light.png) | [00-projects-desktop-dark.png](screenshots/00-projects-desktop-dark.png) | [00-projects-mobile-light.png](screenshots/00-projects-mobile-light.png) | [00-projects-mobile-dark.png](screenshots/00-projects-mobile-dark.png) |
| **Дашборд проекта** | [01-dashboard-desktop-light.png](screenshots/01-dashboard-desktop-light.png) | [01-dashboard-desktop-dark.png](screenshots/01-dashboard-desktop-dark.png) | [01-dashboard-mobile-light.png](screenshots/01-dashboard-mobile-light.png) | [01-dashboard-mobile-dark.png](screenshots/01-dashboard-mobile-dark.png) |
| **Тест-кейсы** | [02-cases-desktop-light.png](screenshots/02-cases-desktop-light.png) | [02-cases-desktop-dark.png](screenshots/02-cases-desktop-dark.png) | [02-cases-mobile-light.png](screenshots/02-cases-mobile-light.png) | [02-cases-mobile-dark.png](screenshots/02-cases-mobile-dark.png) |
| **Тест-прогоны (Runs)** | [03-runs-desktop-light.png](screenshots/03-runs-desktop-light.png) | [03-runs-desktop-dark.png](screenshots/03-runs-desktop-dark.png) | [03-runs-mobile-light.png](screenshots/03-runs-mobile-light.png) | [03-runs-mobile-dark.png](screenshots/03-runs-mobile-dark.png) |
| **Runner (выполнение)** | [04-runner-desktop-light.png](screenshots/04-runner-desktop-light.png) | [04-runner-desktop-dark.png](screenshots/04-runner-desktop-dark.png) | [04-runner-mobile-light.png](screenshots/04-runner-mobile-light.png) | [04-runner-mobile-dark.png](screenshots/04-runner-mobile-dark.png) |
| **Настройки и интеграции** | [05-settings-desktop-light.png](screenshots/05-settings-desktop-light.png) | [05-settings-desktop-dark.png](screenshots/05-settings-desktop-dark.png) | [05-settings-mobile-light.png](screenshots/05-settings-mobile-light.png) | [05-settings-mobile-dark.png](screenshots/05-settings-mobile-dark.png) |
| **Глобальный поиск (`Cmd+K`)** | [06-search-desktop-light.png](screenshots/06-search-desktop-light.png) | [06-search-desktop-dark.png](screenshots/06-search-desktop-dark.png) | — | — |
