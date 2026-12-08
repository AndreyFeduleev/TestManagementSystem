# Release Notes (CHANGELOG)

Все значимые изменения проекта **Testfed** фиксируются в этом файле в формате [Keep a Changelog](https://keepachangelog.com/ru/1.1.0/).
После каждого обновления вместе с `CHANGELOG.md` актуализируются инструкции в [`docs/INSTALLATION.md`](docs/INSTALLATION.md) и [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md).

---

## [Unreleased]

## [1.1.0] - 2026-12-09

### Добавлено и улучшено (Added & Improved — Палитры тем, Mattermost/Telegram и Mobile Runner MVP)
- **Спокойные цветовые гаммы в стиле Chrome для светлой и тёмной темы ([`theme.tsx`](apps/web/src/theme.tsx), [`index.css`](apps/web/src/index.css), [`Layout.tsx`](apps/web/src/components/Layout.tsx)):**
  - В меню выбора темы в хедере добавлены 4 приглушённые палитры в стиле Chrome: **`Синий`** (`blue`), **`Стальной`** (`slate`), **`Лаванда`** (`lavender`) и **`Аква`** (`aqua`), работающие и в светлом, и в тёмном режиме (сохраняются в `localStorage`).
  - Введены отдельные токены `--accent-text` и `--surface-header` для гарантированной читаемости акцентного текста на карточках и полупрозрачных бейджах; добавлен автотест проверки контрастности WCAG AA по всем 8 комбинациям ([`theme-contrast.spec.ts`](e2e/theme-contrast.spec.ts)).
- **Уведомления в Mattermost и Telegram ([`automationAlertsService.ts`](apps/server/src/services/automationAlertsService.ts), [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx)):**
  - Добавлен канал **`mattermost`** (`{ username: 'Testfed', text }`) в [`AutomationAlertChannelSchema`](packages/shared/src/index.ts), [`types.ts`](apps/web/src/types.ts) и настройки уведомлений с подсказками и плейсхолдерами для Telegram и Mattermost.
  - Добавлен интеграционный тест [`stage34-telegram-mattermost-alerts.test.ts`](apps/server/tests/stage34-telegram-mattermost-alerts.test.ts) с проверкой тестовой отправки, закрытия ручного прогона и падения CI-прогона.
- **Мобильный и планшетный Runner MVP ([`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx), [`mobile-runner.spec.ts`](e2e/mobile-runner.spec.ts)):**
  - Исправлены перенос длинных заголовков (`min-w-0 break-words`) и ширина поля ввода статуса на узких экранах (`360px`).
  - Добавлен Playwright-тест проверки отсутствия горизонтального скролла и кликабельности статусов в Runner на разрешениях **Galaxy (`360×800`)**, **iPhone (`390×844`)**, **Pixel (`412×915`)**, **iPad (`768×1024`)** и **iPad Air (`820×1180`)**.

### Добавлено и изменено (Added & Changed — RBAC v2: матричные права и роли на проект)
- **Разделение прав `projects.edit` и `runs.manage` ([`packages/shared/src/index.ts`](packages/shared/src/index.ts), [`types.ts`](apps/web/src/types.ts)):**
  - Право **`projects.edit`** (переименование и изменение метаданных проекта) убрано у роли `tester` и оставлено только у `admin` и `lead`.
  - Введено отдельное право **`runs.manage`** (`admin`, `lead`) для закрытия/переоткрытия прогонов и управления тест-планами, тогда как **`runs.write`** (`admin`, `lead`, `tester`) отвечает за создание и прохождение прогонов. Соответствующие элементы интерфейса скрыты в [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) и [`RunsPage.tsx`](apps/web/src/pages/RunsPage.tsx).
- **Роли участников на уровне конкретного проекта (`project_members.role`):**
  - В [`projectAccess.ts`](apps/server/src/auth/projectAccess.ts) добавлены `getEffectiveProjectRole` и `assertProjectPermission`: роль, назначенная пользователю в конкретном проекте (`lead` / `tester` / `viewer`), переопределяет его глобальную роль при проверке прав внутри этого проекта.
  - В [`projects.ts`](apps/server/src/routes/projects.ts) (`GET/PUT /api/v1/projects/:projectId/members`) и модалке «Доступ к проекту» в [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx) добавлен выбор проектной роли для каждого участника.
- **Приглашение наблюдателей (`viewer`) ролью `lead`:**
  - `POST /api/v1/users/invite` в [`users.ts`](apps/server/src/routes/users.ts) разрешён для `lead` только при создании инвайта с ролью `viewer` (попытка пригласить другую роль возвращает `403`).
  - В модалке «Доступ к проекту» в [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx) для `lead` и `admin` добавлена форма **`+ Добавить наблюдателя`** (генерация одноразовой ссылки-приглашения `viewer` без перехода в общие настройки).
- **Строгий режим изоляции проектов (`STRICT_PROJECT_MEMBERSHIP`):**
  - В [`config.ts`](apps/server/src/config.ts) и [`.env.example`](.env.example) добавлена переменная `STRICT_PROJECT_MEMBERSHIP` (по умолчанию `false`). При значении `true` пользователи с ролями `lead` и `tester` без назначений в `project_members` видят 0 проектов до явного добавления администратором или лидом.
- **Тесты RBAC v2:**
  - Добавлен [`stage33-rbac-v2.test.ts`](apps/server/tests/stage33-rbac-v2.test.ts), обновлены [`stage14-rbac-roles.test.ts`](apps/server/tests/stage14-rbac-roles.test.ts) и [`web-core.test.ts`](apps/web/tests/web-core.test.ts).

### Добавлено (Added — Навигация, кросс-проектные прогоны и изоляция отделов, Этап 5)
- **Разделение верхнего меню, дашборд и глобальные прогоны (`/runs`, `/dashboard`):**
  - Верхнее меню в [`Layout.tsx`](apps/web/src/components/Layout.tsx) разделено на **`Проекты`**, **`Прогоны`**, **`Дашборд`** и **`Настройки`** (включая мобильную нижнюю панель), а с карточек проектов в [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx) убраны дублирующие кнопки «Прогоны» и «Дашборд» (оставлена кнопка «Библиотека»).
  - В [`DashboardPage.tsx`](apps/web/src/pages/DashboardPage.tsx) и [`App.tsx`](apps/web/src/App.tsx) добавлен глобальный маршрут `/dashboard` с селектором проекта.
  - Добавлена страница [`AllRunsPage.tsx`](apps/web/src/pages/AllRunsPage.tsx) (`/runs`) со списком всех прогонов по доступным проектам, фильтрами (поиск, проект, статус `Все / Открытые / Закрытые`) и модалкой создания кросс-проектного прогона.
  - На бэкенде добавлены эндпоинты `GET /api/v1/runs` и `POST /api/v1/runs` ([`runs.ts`](apps/server/src/routes/runs.ts), [`runsService.ts`](apps/server/src/services/runsService.ts), [`CreateCrossProjectRunInputSchema`](packages/shared/src/index.ts)).
- **Изоляция доступа по отделам (`project_members`):**
  - В [`projectAccess.ts`](apps/server/src/auth/projectAccess.ts) добавлена функция `getAccessibleProjectIds`: пользователи с ролями `tester` и `lead` без назначений по-прежнему видят все проекты, но при привязке к конкретным проектам в [`projects.ts`](apps/server/src/routes/projects.ts) изолируются в рамках своего отдела. Модалка доступа в [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx) теперь отображает всех не-админ пользователей с их ролями.
  - Добавлен автотест [`stage32-global-runs-dept-isolation.test.ts`](apps/server/tests/stage32-global-runs-dept-isolation.test.ts).

### Исправлено и улучшено (Fixed & Improved — Liquid Glass и мобильная адаптация)
- **Палитра, кнопки и тени Liquid Glass:**
  - Переведены цвета акцента и семантических статусов в [`index.css`](apps/web/src/index.css) на спокойные приглушённые CSS-переменные (`--accent` `#3B68B8` / `#4F80D1`, `--semantic-green`, `--semantic-red`, `--semantic-amber`), что снижает нагрузку на зрение и подготавливает систему для будущих пресетов цветовой гаммы.
  - В [`Button.tsx`](apps/web/src/components/ui/Button.tsx) и [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx) уменьшено скругление (`rounded-[10px]` / `rounded-xl`) и убраны цветные светящиеся тени над кнопками «Библиотека» в светлой теме; подписи «Библиотека», «Прогоны», «Дашборд» на карточках проектов отображаются целиком без обрезки.
  - В [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) кнопки статусов пунктов чек-листа переведены на перенос под текст на ширине планшета (`lg:flex-row`), чтобы текст пунктов оставался широким и читаемым на телефонах (`390px`) и планшетах (`768px`).

### Изменено (Changed — UI-дизайн, Этап 4)
- **Единая дизайн-система Apple Liquid Glass на всех страницах:**
  - Убран временный переключатель `Apple UIKit / Liquid Glass` — **Apple Liquid Glass** сделан единым постоянным стилем оформления для всего приложения ([`index.css`](apps/web/src/index.css), [`theme.tsx`](apps/web/src/theme.tsx), [`Layout.tsx`](apps/web/src/components/Layout.tsx)).
  - Все общие UI-примитивы ([`Card.tsx`](apps/web/src/components/ui/Card.tsx), [`Button.tsx`](apps/web/src/components/ui/Button.tsx), [`Input.tsx`](apps/web/src/components/ui/Input.tsx), [`Textarea.tsx`](apps/web/src/components/ui/Textarea.tsx), [`Select.tsx`](apps/web/src/components/ui/Select.tsx), [`Dialog.tsx`](apps/web/src/components/ui/Dialog.tsx), [`Sheet.tsx`](apps/web/src/components/ui/Sheet.tsx), [`DropdownMenu.tsx`](apps/web/src/components/ui/DropdownMenu.tsx), [`Badge.tsx`](apps/web/src/components/ui/Badge.tsx)) переведены на стеклянные поверхности, капсульную геометрию, System Blue (`#007AFF` / `#0A84FF`) и системные цвета Apple.
  - Капсульные Segmented Control вкладки и бейджи проектов унифицированы на всех страницах проекта: [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx), [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx), [`RunsPage.tsx`](apps/web/src/pages/RunsPage.tsx), [`AutomationPage.tsx`](apps/web/src/pages/AutomationPage.tsx), [`DashboardPage.tsx`](apps/web/src/pages/DashboardPage.tsx).

### Изменено (Changed — Инфраструктура, Этап 3)
- **Production-усиление SQLite (с сохранением поддержки PostgreSQL):**
  - В [`connection.ts`](apps/server/src/db/connection.ts) добавлены production PRAGMA для SQLite: `busy_timeout = 10000`, `temp_store = MEMORY`, а для файловой БД также `journal_mode = WAL`, `synchronous = NORMAL`, `cache_size = -64000` (64 МБ), `mmap_size = 268435456` (256 МБ) и `PRAGMA optimize` при корректном закрытии соединения.
  - В [`docker-compose.prod.yml`](docker-compose.prod.yml) production-конфигурация переведена на **SQLite по умолчанию** (`DATABASE_URL` опционален, `mem_limit: 1536m`, `BACKUP_SCHEDULE_HOURS=24`, `BACKUP_RETENTION_COUNT=14`), а сервис `postgres` вынесен в профиль `--profile postgres` (поддержка PostgreSQL в коде полностью сохранена для масштабирования). В [`docker-compose.yml`](docker-compose.yml) `mem_limit` также увеличен до `1536m`.
  - Добавлен тест [`stage31-sqlite-hardening.test.ts`](apps/server/tests/stage31-sqlite-hardening.test.ts), проверяющий все PRAGMA и онлайн ZIP-бэкап.

### Изменено (Changed — Инфраструктура, Этап 2)
- **Frontend-стек и тест-раннер:**
  - Обновлены **`react`** и **`react-dom`** до **`^19.3.1`** (вместе с `@types/react@^19.3.3` и `@types/react-dom@^19.3.0`) в [`apps/web/package.json`](apps/web/package.json).
  - Сборщик обновлён до **Vite `^8.4.1`** (`@vitejs/plugin-react@^6.3.1`), а **Tailwind CSS** и `@tailwindcss/vite` — до **`^4.3.5`**; `manualChunks` в [`apps/web/vite.config.ts`](apps/web/vite.config.ts) переведён на функциональный синтаксис для совместимости с Rolldown в Vite 8.
  - Тест-раннер **Vitest** обновлён до **`^5.1.2`** в [`apps/web/package.json`](apps/web/package.json) и [`apps/server/package.json`](apps/server/package.json).

### Изменено (Changed — Инфраструктура, Этап 1)
- **Runtime и сборка:**
  - Среда выполнения обновлена до **Node.js 26 LTS** (`v26.14.0`): добавлен [`.nvmrc`](.nvmrc), поле `"engines": { "node": ">=26.0.0" }` в [`package.json`](package.json), обновлены [`Dockerfile`](Dockerfile) (`node:26-bookworm-slim`) и workflows GitHub Actions ([`ci.yml`](.github/workflows/ci.yml), [`release.yml`](.github/workflows/release.yml)).
  - Компилятор **TypeScript** обновлён до **`6.0.3`** во всех workspace-пакетах ([`packages/shared/package.json`](packages/shared/package.json), [`apps/server/package.json`](apps/server/package.json), [`apps/web/package.json`](apps/web/package.json)), добавлен [`apps/web/src/vite-env.d.ts`](apps/web/src/vite-env.d.ts) и обновлён тип `JsonWebKey` в [`ssoService.ts`](apps/server/src/services/ssoService.ts).
  - Драйвер SQLite **`better-sqlite3`** обновлён до **`^13.2.0`** (вместе с `@types/better-sqlite3@^9.6.0` и `@types/node@^26.6.11` в [`apps/server/package.json`](apps/server/package.json)).

### Исправлено и улучшено (Fixed & Improved)
- **Библиотека, карточка теста и редактор:**
  - Выравнена кнопка **«Общие шаги»** в тулбаре [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx) и расширен триггер глобального поиска `Cmd+K` в [`Layout.tsx`](apps/web/src/components/Layout.tsx).
  - Добавлено закрытие редактора [`ItemEditorModal.tsx`](apps/web/src/components/ItemEditorModal.tsx) по клавише `Escape` и клику по фону, кнопка **«Удалить»** в футере `ItemDetailSheet` и `ItemEditorModal`, а также убрана дублирующая кнопка **«Изменить»** из шапки [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx) (оставлена в футере).
  - В [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx) длительность CI отформатирована в читаемый вид (`мс` / `с`), а ссылка `CI` оформлена в виде компактной пилюли.
  - Перебалансирована ширина фильтров в [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx): списки «Все приоритеты» и «Все теги» больше не обрезаются; добавлена кнопка очистки поиска `×` и кнопка **«Сбросить фильтры и поиск»** в пустом состоянии.
  - В [`ItemEditorModal.tsx`](apps/web/src/components/ItemEditorModal.tsx) добавлено прикрепление изображений/файлов (включая мультивыбор и вставку скриншотов через **`Ctrl+V` / `Cmd+V`**) уже на этапе создания нового тест-кейса или чек-листа.
- **Проекты и настройки:**
  - Убран дублирующий верхний баннер ошибки при клиентской валидации кода проекта в [`ProjectsPage.tsx`](apps/web/src/pages/ProjectsPage.tsx), унифицированы и сокращены подсказки и ограничения (`maxLength=16` для кода, `maxLength=120` и подсказка для названия проекта во всех формах создания, редактирования и клонирования).
  - В [`Select.tsx`](apps/web/src/components/ui/Select.tsx) и [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) добавлены выравнивание выпадающего списка (`align="end"`), ограничение высоты и стрелки прокрутки.
- **Прогоны (Runner) и публичные отчёты:**
  - Исправлен циклический переход **«Следующий непройденный →»** в [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) (без зацикливания между двумя тестами).
  - Повторный клик по активному статусу (или повторное нажатие клавиш `1–4`, а также повторная отметка `Ошибка`/`Блок`/`Пропуск` у пункта чек-листа) снимает статус обратно в `untested`.
  - Добавлена навигация с клавиатуры по пунктам чек-листа и тестам (`↑`/`↓` или `J`/`K` с плавным центрированием и доскроллом страницы на границах списка, `Space`/`Enter` — отметить/снять `ОК`, `F`/`B`/`S` — `Ошибка`/`Блок`/`Пропуск`).
  - Фильтр **«Без исполнителя»** автоматически скрывается, когда все тесты в прогоне уже назначены.
  - Расширена модалка **«Публичная ссылка на отчёт»** (`max-w-lg`, сетка `6+3+3` без переноса кнопки).
- **Интеграция с YouTrack и создание багов:**
  - В [`youtrackAdapter.ts`](apps/server/src/services/trackers/youtrackAdapter.ts) добавлено получение схемы полей без прав Project Admin (fallback через `/api/issues` и `/api/users/me/drafts`), разворачивание групп пользователей (`users(login)`) и передача точного `$type` (`MultiEnumIssueCustomField`, `SingleOwnedIssueCustomField`, `SingleUserIssueCustomField`, `StateIssueCustomField` и др.) — устранена ошибка `Incompatible field type`.
  - Переработана модалка **«Создать баг в трекере»** в [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx): кнопка создания бага на каждом пункте чек-листа, фильтрация только `failed`/`blocked` пунктов в общем шаблоне, поля **«Версия билда»** (сохраняется на прогон) и **«Стенд / окружение»**, отключение авто-выбора значений по умолчанию с проверкой обязательных полей, умные подсказки для `Estimation` / `Start date` и выбор доп. полей внизу списка с подсветкой и скроллом.
- **Нагрузочное тестирование и документация:**
  - Добавлен многопользовательский HTTP-сценарий нагрузочного тестирования [`loadtest.ts`](apps/server/src/scripts/loadtest.ts) (`pnpm loadtest`: 1 пользователь + команда 5 чел., проверено на SQLite и PostgreSQL 16).
  - В [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) добавлена сравнительная таблица «Мастер в проекте vs Настройки» для подключения CI/CD.
- **Импорт и CI-онбординг:**
  - В [`CsvImportModal.tsx`](apps/web/src/components/CsvImportModal.tsx) добавлена кнопка удаления загруженного файла / очистки текста на шаге 1, исправлено живое обновление счётчика `Импортировать (N)` при удалении строк на шаге 3, убран лишний символ `+` в кнопке `+ Добавить шаг`, а пример `SAMPLE_MD` приведён к каноническому формату.
  - В [`formatsService.ts`](apps/server/src/services/formatsService.ts) и [`csvEngine.ts`](apps/server/src/services/csvEngine.ts) добавлено корректное разделение `->` / `→` в `expectedHint` («Детали») при импорте чек-листов из Markdown и CSV/XLSX.
  - В [`i18n.tsx`](apps/web/src/i18n.tsx) обновлены тексты вкладки загрузки файла в `CiConnectModal` с указанием поддержки **Playwright JSON, JUnit XML и Allure JSON** (`.json / .xml`).

---

## [1.0.0] - 2026-12-06

### Стабильный релиз (General Availability)
- **Сквозной браузерный E2E Quality Gate:** добавлен набор [core-flows.e2e.spec.ts](e2e/core-flows.e2e.spec.ts) (всего 9 реальных браузерных Playwright E2E-тестов в `pnpm test:e2e`, включая Shared Steps, Custom Fields, `Cmd+K` поиск и комментарии, публичные ссылки `/r/:token`, тест-планы, сравнение прогонов, дашборд и загрузку Playwright/JUnit XML). Исправлен повторный переход по `?item=` deep link через `Cmd+K` внутри одного проекта.
- **UX кастомных полей и экспорт/импорт:** добавлен UI-фильтр по кастомным полям в [RepositoryPage.tsx](apps/web/src/pages/RepositoryPage.tsx), человекочитаемые названия полей в [ItemDetailSheet.tsx](apps/web/src/components/ItemDetailSheet.tsx), а также полный round-trip кастомных полей при JSON-экспорте и импорте ([formatsService.ts](apps/server/src/services/formatsService.ts), [csvService.ts](apps/server/src/services/csvService.ts)).
- **OpenAPI 3.1 и документация REST API:** добавлен эндпоинт `GET /api/v1/openapi.json` ([openapi.ts](apps/server/src/routes/openapi.ts)) и руководство для интеграторов [docs/API.md](docs/API.md).
- **Автоматическая публикация релизов и Docker-образов (GHCR):** добавлен workflow [release.yml](.github/workflows/release.yml) для multi-arch (`linux/amd64`, `linux/arm64`) сборки `ghcr.io/feduleeff/testfed` и автоматического создания GitHub Release по тегам `v*`.
- **Нагрузочная верификация:** пройден бенчмарк на 5 000+ кейсов (`pnpm benchmark`), 83 серверных теста, 5 веб-тестов, 9 браузерных E2E и 44 визуальных snapshot-теста.

---

## [0.9.0] - 2026-12-06

### Добавлено и улучшено (Added & Changed)
- **Командная работа (`Cmd+K` поиск, комментарии к кейсам, публичные ссылки на отчёты):**
  - Добавлена миграция [`012_comments_and_report_shares.ts`](apps/server/src/db/migrations/012_comments_and_report_shares.ts) (`test_item_comments`, `run_report_shares`), сервис [`collaborationService.ts`](apps/server/src/services/collaborationService.ts) и маршруты [`collaboration.ts`](apps/server/src/routes/collaboration.ts).
  - Реализована глобальная палитра быстрого поиска **`Cmd+K` / `Ctrl+K`** ([`CommandPalette.tsx`](apps/web/src/components/CommandPalette.tsx), `GET /api/v1/search?q=...`) по проектам, тест-кейсам, прогонам и тест-планам с соблюдением проектной изоляции `viewer`.
  - В карточке кейса [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx) добавлена лента комментариев (`GET/POST /api/v1/items/:itemId/comments`, `DELETE /api/v1/comments/:commentId`).
  - В [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) добавлена генерация и отзыв публичных read-only ссылок на HTML-отчёты (`/r/:token`, с опциональным сроком жизни и `X-Robots-Tag: noindex, nofollow`, без авторизации).
- **Масштабирование библиотеки (`Shared Steps` и `Custom Fields`):**
  - Добавлена миграция [`013_shared_steps_custom_fields.ts`](apps/server/src/db/migrations/013_shared_steps_custom_fields.ts) (`shared_steps`, `test_steps.shared_step_id`, `project_custom_fields`, `test_items.custom_fields_json`), сервис [`libraryService.ts`](apps/server/src/services/libraryService.ts) и маршруты [`library.ts`](apps/server/src/routes/library.ts).
  - Переиспользуемые блоки **«Общие шаги»** ([`SharedStepsModal.tsx`](apps/web/src/components/SharedStepsModal.tsx)) можно вставлять в тест-кейсы в [`ItemEditorModal.tsx`](apps/web/src/components/ItemEditorModal.tsx): редактирование блока обновляет все ссылающиеся кейсы, при этом исторические снимки в уже созданных тест-прогонах остаются неизменными.
  - Проектные **кастомные поля** (`text`, `select`, `url`, `boolean`) настраиваются в [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx), заполняются в редакторе, отображаются в карточке и поддерживают фильтрацию (`?cfKey=...&cfValue=...`).
- **Упрощённое подключение и универсальный CI-приём (`Playwright`, `JUnit XML`, `Allure JSON`):**
  - Добавлена миграция [`011_github_ci_sync.ts`](apps/server/src/db/migrations/011_github_ci_sync.ts) (`project_github_configs`), сервис [`githubSyncService.ts`](apps/server/src/services/githubSyncService.ts) (Pull-синхронизация GitHub Actions + ZIP-артефактов Playwright / JUnit XML / Allure JSON, работает даже на `localhost`) и чистые парсеры [`automationParsers.ts`](apps/server/src/services/automationParsers.ts) для **JUnit XML** (Pytest, Jest, Vitest, Cypress, Go, Java) и **Allure JSON**.
  - В [`automation.ts`](apps/server/src/routes/automation.ts) добавлены `GET /api/v1/automation/uploader.mjs` и прямой приём сырого Playwright JSON, `Content-Type: application/xml` (JUnit XML) и Allure JSON в `POST /api/v1/projects/:projectId/automation/ingest`.
  - Создан мастер [`CiConnectModal.tsx`](apps/web/src/components/CiConnectModal.tsx) (3 вкладки: Загрузить `.json`/`.xml`, Из GitHub Actions, Авто-отправка из CI с режимами `curl`, `uploader.mjs` и `JUnit XML`).
- **Автотесты и GitHub Actions E2E:**
  - Добавлены серверные тесты [`stage27`](apps/server/tests/stage27-ci-onboarding-github-sync.test.ts), [`stage28`](apps/server/tests/stage28-search-comments-shares.test.ts), [`stage29`](apps/server/tests/stage29-shared-steps-custom-fields.test.ts) и [`stage30`](apps/server/tests/stage30-universal-ci-parsers.test.ts) (всего 30 тестовых файлов, 83 теста).
  - Добавлены браузерные E2E-тесты Playwright [`e2e/ci-onboarding.spec.ts`](e2e/ci-onboarding.spec.ts) (`pnpm test:e2e`, 4 теста) и подключены в [`.github/workflows/ci.yml`](.github/workflows/ci.yml).

---

## [0.8.0] - 2026-12-04

### Добавлено и улучшено (Added & Changed)
- **Тест-планы (Milestones / Релизы) и сравнение прогонов (Run Diff):**
  - Добавлена миграция [`010_test_plans.ts`](apps/server/src/db/migrations/010_test_plans.ts) (таблица `test_plans` и колонка `plan_id` на `test_runs`) и сервис [`testPlansService.ts`](apps/server/src/services/testPlansService.ts).
  - Реализованы эндпоинты [`runs.ts`](apps/server/src/routes/runs.ts): `GET/POST /api/v1/projects/:projectId/plans`, `PATCH/DELETE /api/v1/plans/:planId` и `GET /api/v1/projects/:projectId/runs/compare`.
  - В [`RunsPage.tsx`](apps/web/src/pages/RunsPage.tsx) добавлены панель тест-планов с агрегированным прогрессом и фильтром, привязка прогона к тест-плану при создании и модальное окно **«Сравнить прогоны»** (регрессии / исправлено / добавлено / удалено).
- **Прямые ссылки (Deep links), уведомления о закрытии прогона и автобэкапы по расписанию:**
  - Добавлена миграция [`009_alert_run_closed.ts`](apps/server/src/db/migrations/009_alert_run_closed.ts) (`trigger_on_run_closed`) и функция `dispatchRunClosedAlerts` в [`automationAlertsService.ts`](apps/server/src/services/automationAlertsService.ts) (Slack / Telegram / Generic Webhook срабатывает при закрытии прогона).
  - Поддержка `?item=` в [`App.tsx`](apps/web/src/App.tsx), [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx) и [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx), кнопки копирования ссылки в [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx) и `RunnerPage`, а также автоподстановка deep links в описание бага YouTrack / Jira ([`integrations.ts`](apps/server/src/routes/integrations.ts)).
  - В [`backupService.ts`](apps/server/src/services/backupService.ts), [`index.ts`](apps/server/src/index.ts) и [`backup.ts`](apps/server/src/scripts/backup.ts) добавлены планировщик автобэкапов (`BACKUP_SCHEDULE_HOURS`, `BACKUP_RETENTION_COUNT`, `BACKUP_DIR`), ротация архивов (`pnpm backup -- --rotate`) и `pg_dump` для PostgreSQL.
- **Production Deploy Pack:**
  - Добавлены [`docker-compose.prod.yml`](docker-compose.prod.yml) (PostgreSQL 16 + `AUTH_MODE=multi-user` + Caddy 2 с автоматическим HTTPS), [`deploy/Caddyfile`](deploy/Caddyfile) и [`.env.prod.example`](.env.prod.example).

---

## [0.7.0] - 2026-12-04

### Добавлено и улучшено (Added & Changed)
- **Этап 4 — командные функции QA (назначение исполнителей в прогонах и дашборд проекта):**
  - Добавлена миграция [`008_run_item_assignees.ts`](apps/server/src/db/migrations/008_run_item_assignees.ts) (`assigned_to` + индекс в `run_items`).
  - Реализованы API назначения одиночных и массовых кейсов ([`runsService.ts`](apps/server/src/services/runsService.ts), [`runs.ts`](apps/server/src/routes/runs.ts): `POST /api/v1/runs/:runId/assign`, `GET /api/v1/projects/:projectId/assignees`) и сводка проекта ([`dashboardService.ts`](apps/server/src/services/dashboardService.ts), [`projects.ts`](apps/server/src/routes/projects.ts): `GET /api/v1/projects/:projectId/dashboard`).
  - В [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) добавлены фильтры `Все / Мои / Не назначено`, массовое назначение отфильтрованных тестов, выбор исполнителя в карточке теста и кнопка **«Взять себе»** в 1 клик.
  - Добавлена страница дашборда проекта [`DashboardPage.tsx`](apps/web/src/pages/DashboardPage.tsx) (`/projects/:projectId/dashboard`) с KPI покрытия авто-тестами, последними прогонами, распределением по приоритетам, сводкой CI и списком связанных дефектов, а также эталонные скриншоты в [`visual.spec.ts`](e2e/visual.spec.ts).
- **Этап 3 мониторинга авто-тестов (CI-аналитика, Flaky-детектор, история кейса и уведомления):**
  - Добавлена миграция [`007_automation_alerts.ts`](apps/server/src/db/migrations/007_automation_alerts.ts) (таблица `automation_alert_webhooks`).
  - Реализованы сервисы [`automationAnalyticsService.ts`](apps/server/src/services/automationAnalyticsService.ts) (тренд `pass-rate`, среднее время прогонов, детектор flaky-тестов по ретраям и сменам `passed ↔ failed`, история запусков тест-кейса) и [`automationAlertsService.ts`](apps/server/src/services/automationAlertsService.ts) (уведомления в **Slack**, **Telegram** и **Generic Webhook** с фильтрацией по ветке, порогу `minPassRatePct`, шифрованием URL/токена и защитой от SSRF).
  - В [`AutomationPage.tsx`](apps/web/src/pages/AutomationPage.tsx) добавлены KPI-карточки, интерактивный график тренда `Pass Rate` и панель **«Нестабильные (Flaky) тесты»**; в [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx) — блок **«История CI (Playwright)»**; в [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) — управление и тестирование CI-уведомлений.
- **Оптимизация фронтенд-бандла и GitHub Actions CI:**
  - В [`App.tsx`](apps/web/src/App.tsx) и [`vite.config.ts`](apps/web/vite.config.ts) добавлен code-splitting (`React.lazy` + `Suspense` по страницам и `manualChunks` для `vendor-react`, `vendor-radix`, `vendor-icons`).
  - Добавлен workflow [`.github/workflows/ci.yml`](.github/workflows/ci.yml) для автоматического запуска `pnpm build`, `pnpm typecheck`, `pnpm test` и сборки Docker-образа при `push`/`pull_request` в `main`.

---

## [0.6.0] - 2026-12-04

### Добавлено и улучшено (Added & Changed)
- **Скриншотные эталонные тесты (Playwright Visual Regression):**
  - Добавлен конфиг [`playwright.config.ts`](playwright.config.ts), детерминированный сервер сидирования [`e2e/start-visual-server.mjs`](e2e/start-visual-server.mjs) и набор тестов [`e2e/visual.spec.ts`](e2e/visual.spec.ts) с эталонными PNG-снимками в [`e2e/visual.spec.ts-snapshots/`](e2e/visual.spec.ts-snapshots).
  - Покрыты 3 брейкпоинта (**Desktop `1280×800`**, **Tablet `768×1024`**, **Mobile `390×844`**) в **Светлой** и **Тёмной** темах для всех основных экранов (`Projects`, `Repository`, `Runs`, `Runner`, `Automation`, `Settings`) + проверка выпадающего списка приоритета в модалке редактора без обрезания текста (`pnpm test:visual` / `pnpm test:visual:update`).
- **Синхронизация CI-прогонов Playwright с ручными тест-прогонами (Этап 2 мониторинга авто-тестов):**
  - Добавлена миграция [`006_run_automation_sync.ts`](apps/server/src/db/migrations/006_run_automation_sync.ts) (`result_source`, `automation_result_id` в `run_items`).
  - В [`automationService.ts`](apps/server/src/services/automationService.ts) реализована синхронизация результатов при передаче `linkedRunId` (`TESTFED_RUN_ID`) с агрегацией матричных браузеров (`failed > passed > skipped`) и правилом разрешения конфликтов (**Вариант A**): CI обновляет `untested` и ранее авто-обновлённые тесты, но не перезаписывает ручные вердикты QA (если не передан `overwriteManual: true` / `TESTFED_OVERWRITE_MANUAL=true`) и не трогает закрытые прогоны.
  - Скрипт [`testfed-playwright-upload.mjs`](scripts/testfed-playwright-upload.mjs) и сниппеты в [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) дополнены переменными `TESTFED_RUN_ID` и `TESTFED_OVERWRITE_MANUAL`.
  - В [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) добавлены кнопка копирования **`RUN ID`**, бейджи **`Авто`** / **`Вручную`** в списке и карточке теста, панель **«Последний авто-прогон (CI)»** (статус, ссылка на билд, stack trace, скриншоты падения с лайтбоксом, предзаполнение данных при создании бага), а в [`AutomationPage.tsx`](apps/web/src/pages/AutomationPage.tsx) — переход **«Открыть тест-прогон»** к связанному ручному прогону.
  - В [`runReportService.ts`](apps/server/src/services/runReportService.ts) добавлены бейджи `Auto` / `Manual` в HTML-отчёт.
- **Полноценная тёмная тема (Light / Dark / System) и завершение UI Kit (Фазы A и B):**
  - Внедрена система токенов поверхности и границ в [`index.css`](apps/web/src/index.css) (`@custom-variant dark (&:where(.dark, .dark *));`, `:root` / `.dark`), CSP-безопасный анти-FOUC скрипт [`theme-init.js`](apps/web/public/theme-init.js), провайдер [`theme.tsx`](apps/web/src/theme.tsx) и переключатель темы в [`Layout.tsx`](apps/web/src/components/Layout.tsx) (`Светлая` / `Тёмная` / `Системная`).
  - Расширен UI Kit в [`apps/web/src/components/ui/`](apps/web/src/components/ui/index.ts): добавлены `Button`, `Input`, `Badge`, `Card`, `Dialog`; улучшен [`Select.tsx`](apps/web/src/components/ui/Select.tsx) (`collisionPadding={12}`, `max-w-[min(24rem,calc(100vw-24px))]`, перенос длинных пунктов и расширены узкие селекты в `SettingsPage`, `ImportReviewStep`, `AutomationPage`, `RunnerPage` против обрезания текста).
  - Все страницы и модальные окна (`AuthPage`, `ProjectsPage`, `SettingsPage`, `RepositoryPage`, `RunsPage`, `AutomationPage`, `RunnerPage`, `ConfirmModal`, `PromptModal`, `ItemDetailSheet`, `ItemEditorModal`, `CsvImportModal`) переведены на единый UI Kit и тёмную тему с контрастным текстом.
- **Мониторинг авто-тестов Playwright и интеграция с CI (GitHub Actions / GitLab CI / Jenkins):**
  - Добавлена миграция [`005_automation.ts`](apps/server/src/db/migrations/005_automation.ts) (таблицы `project_api_tokens`, `automation_runs`, `automation_results`, `automation_attachments`) и сервис [`automationService.ts`](apps/server/src/services/automationService.ts).
  - Реализованы эндпоинты [`automation.ts`](apps/server/src/routes/automation.ts): управление проектными API-токенами (`tf_...`), приём нативных JSON-отчётов Playwright и нормализованных результатов (`POST /api/v1/projects/:projectId/automation/ingest`) с авто-матчингом по `[CODE]` / `@CODE`, очисткой ANSI-кодов, сохранением скриншотов падений и выдачей ленты/деталей прогонов.
  - Создан автономный скрипт без внешних зависимостей [`testfed-playwright-upload.mjs`](scripts/testfed-playwright-upload.mjs) для запуска на стороне CI-раннеров с авто-определением GitHub Actions / GitLab CI / Jenkins и прикреплением скриншотов упавших тестов.
  - В [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) добавлен блок **«CI / Авто-тесты (API-токены Playwright)»** с созданием/отзывом токенов и готовыми сниппетами для GitHub Actions, GitLab CI и Jenkins.
  - Добавлена вкладка проекта **«Авто-тесты»** ([`AutomationPage.tsx`](apps/web/src/pages/AutomationPage.tsx)) с лентой CI-прогонов, фильтрами (ветка, статус, CI), pass-rate прогресс-баром, раскрываемыми stack trace, просмотром скриншотов и переходом к связанному тест-кейсу в `ItemDetailSheet`.
- **UI Kit на базе Radix UI (`@radix-ui/react-select`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-dialog`):**
  - Созданы единые компоненты [`Select.tsx`](apps/web/src/components/ui/Select.tsx) (`AppSelect`), [`DropdownMenu.tsx`](apps/web/src/components/ui/DropdownMenu.tsx), [`Sheet.tsx`](apps/web/src/components/ui/Sheet.tsx) и [`Textarea.tsx`](apps/web/src/components/ui/Textarea.tsx) (`AutoTextarea`).
  - Все выпадающие списки переведены на портальный рендеринг Radix UI (без обрезания ширины справа), а многострочные поля (`AutoTextarea`) защищены от ручного сжатия и имеют ограничение максимальной высоты с внутренним вертикальным скроллом.
- **Просмотр без редактирования и полноэкранный редактор:**
  - Клик по карточке теста в [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx) открывает правый drawer чтения [`ItemDetailSheet.tsx`](apps/web/src/components/ItemDetailSheet.tsx); кнопка **«Изменить»** переводит в полноэкранный редактор [`ItemEditorModal.tsx`](apps/web/src/components/ItemEditorModal.tsx).
- **Чистое дерево папок и вложенный Drag & Drop (`suites/reorder`):**
  - Действия с папками (создать подраздел, копировать, переименовать, вынести на верхний уровень, удалить) перенесены в контекстное меню `⋮` по наведению на десктопе.
  - Добавлен эндпоинт `POST /api/v1/projects/:projectId/suites/reorder` ([`suites.ts`](apps/server/src/routes/suites.ts)) и Drag & Drop папок для перемещения выше/ниже, вложения в другой раздел или выноса на верхний уровень с проверкой циклов.
- **Полноценный импорт Markdown (`.md`), компактный экспорт и паритет фильтров:**
  - Добавлены серверные эндпоинты `POST /api/v1/projects/:projectId/import/markdown/preview` и `.../import/markdown` ([`formatsService.ts`](apps/server/src/services/formatsService.ts), [`formats.ts`](apps/server/src/routes/formats.ts)), а также вкладка **MD** в [`CsvImportModal.tsx`](apps/web/src/components/CsvImportModal.tsx).
  - Кнопки экспорта объединены в компактное выпадающее меню **«Экспорт ▾»**, а в URL экспорта прокидываются все активные фильтры (`suiteId`, `kind`, `priority`, `tag`, `q`) для всех 4 форматов (`CSV`, `JSON`, `MD`, `XLSX`).
- **Компактные чек-листы в Runner и упрощённый мастер импорта:**
  - В [`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx) длинные подсказки/комментарии пунктов чек-листа скрыты за кнопкой **«Детали ▾»** и раскрываются по клику.
  - В [`ImportMappingStep.tsx`](apps/web/src/components/ImportMappingStep.tsx) технические настройки парсинга свёрнуты в аккордеон, а в [`ImportReviewStep.tsx`](apps/web/src/components/ImportReviewStep.tsx) добавлены подсказки существующих разделов (`<datalist>`) и компактный режим при импорте одного чек-листа.

### Улучшено (Changed)
- **Мобильная и планшетная адаптация (`390px` iPhone + `768px` iPad):**
  - **Навигация и хэдер ([`Layout.tsx`](apps/web/src/components/Layout.tsx)):** на телефонах (`< 768px`) верхний хэдер упрощён до `48px` (логотип + `RU`), а навигация вынесена в фиксированный нижний таббар (`Проекты`, `Библиотека`, `Прогоны`, `Настройки`); на планшетах (`768px+`) кнопки хэдера приведены к единой высоте `36px` с иконками и подписями.
  - **Компактная библиотека ([`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx)):** на телефонах скрыты редкие действия (Импорт/Экспорт) и drag-ручки, фильтры свёрнуты в кнопку `Фильтры`, сокращены подписи (`+ Кейс`, `+ Чек-лист`, `Прогон`), а иконки папок в мобильном drawer не обрезают названия.
  - **Мобильный и планшетный Runner ([`RunnerPage.tsx`](apps/web/src/pages/RunnerPage.tsx)):** на телефонах добавлен переключатель **`Тест` / `Список (N)`** с полосой `← 1/6 →`, чтобы активный тест открывался сразу на первом экране; на iPad (`768px+`) работает 2-колоночный режим (список + карточка) с просторной сеткой статусов `2×2`.
  - **Чек-листы в 1 тап:** крупная главная кнопка-галочка (`44×44px`) для отметки `ОК` в 1 нажатие и кнопки `Ошибка / Блок / Пропуск` высотой `40px`, полноширинное поле `Ключ (YT-42)` и touch-дружественные кнопки `40px` для сохранения заметок и вложений.

---

## [0.5.0] — 2026-12-02

### Добавлено (Added)
- **Массовые операции (Bulk Actions) в библиотеке тестов:**
  - Новый эндпоинт `POST /api/v1/projects/:projectId/items/bulk` (`move`, `set_priority`, `add_tags`, `trash`) и панель массовых действий в [`RepositoryPage.tsx`](apps/web/src/pages/RepositoryPage.tsx) с выбором чекбоксами и мгновенным запуском прогона по выбранным тестам.
- **Drag & Drop в библиотеке и редакторе:**
  - Перетаскивание карточек тестов (или всей выделенной группы) в папки боковой панели и «Без раздела».
  - Перетаскивание шагов и пунктов чек-листа в [`ItemEditorModal.tsx`](apps/web/src/components/ItemEditorModal.tsx) (плюс кнопки `↑ / ↓` для чек-листов).
- **Перезапуск упавших и заблокированных тестов (`Rerun Failed / Blocked`):**
  - Эндпоинт `POST /api/v1/runs/:runId/rerun` и функция `rerunTestRun` (переносит актуальные снапшоты и привязанные баги YouTrack/Jira, а при удалённом исходном тесте использует снапшот прошлого прогона).
  - Кнопка **«Перезапустить упавшие»** на карточке прогона и в шапке Runner.
- **Горячие клавиши в Runner:** `1–4` для статусов (`Успешно`, `Провален`, `Заблокирован`, `Пропущен`), `N`/`→` для следующего непройденного теста и `P`/`←` для предыдущего (работает на любой раскладке клавиатуры и отключается при вводе в поля).
- **Полное резервное копирование (ZIP-бэкап из UI и CLI):**
  - Сервис [`backupService.ts`](apps/server/src/services/backupService.ts) и встроенный ZIP-сборщик [`zipBuilder.ts`](apps/server/src/services/zipBuilder.ts) формируют архив с `manifest.json`, консистентным снимком `tms.db` (через `better-sqlite3` `.backup()`) или JSON-экспортами проектов и всеми файлами из `uploads/`.
  - Эндпоинт `GET /api/v1/admin/backup` (только `admin`), карточка в [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) и CLI-скрипт `pnpm backup` ([`backup.ts`](apps/server/src/scripts/backup.ts)).
- **Обязательные кастомные поля YouTrack при создании бага:**
  - Новый эндпоинт `GET /api/v1/integrations/:integrationId/fields` и метод `YouTrackAdapter.getRequiredFields()` загружают обязательные поля проекта (`canBeEmpty = false`) и их допустимые значения.
  - При ошибке `HTTP 400` от YouTrack с `error_field` (например, `Field required: System`) сервер возвращает структурированный ответ `{ details: { missingField } }`, а форма в Runner автоматически добавляет недостающее поле (plus кнопка **«+ Добавить поле трекера»**).
- **2-режимный мастер импорта и акцентированная загрузка файла:**
  - На Шаге 1 кнопка/зона **«Выбрать файл для импорта»** выделена как основное действие с поддержкой drag-and-drop.
  - На Шаге 2 добавлен выбор пресета **«Тест-кейсы»** (5 базовых колонок) и **«Чек-лист»** (3 базовых колонки) со скрытием второстепенных полей под спойлер, автосопоставлением `Component → Раздел / Папка` и кнопками **«Выбрать все» / «Снять все»** для лишних колонок.
- **Ручной выбор тестов из разных разделов при создании прогона:** третья вкладка **«Выбрать тесты вручную»** в модальном окне прогона с поиском и группировкой по разделам (`itemIds`).
- **Инлайн-добавление наблюдателя (`viewer`) в модальном окне доступа:** кнопка **«+ Добавить наблюдателя»** прямо в окне «Доступ наблюдателей к проекту», отображение приглашённых пользователей со статусом `(ожидает активации)`.

- **Умный 3-шаговый мастер импорта произвольных CSV и Excel (`.xlsx`) таблиц:**
  - В [`CsvImportModal.tsx`](apps/web/src/components/CsvImportModal.tsx) добавлены шаги **1. Файл → 2. Колонки → 3. Проверка и правка** (компоненты [`ImportMappingStep.tsx`](apps/web/src/components/ImportMappingStep.tsx) и [`ImportReviewStep.tsx`](apps/web/src/components/ImportReviewStep.tsx)).
  - Расширенный парсер [`csvEngine.ts`](apps/server/src/services/csvEngine.ts) автоматически распознаёт русские и английские синонимы колонок и приоритетов (`Высокий`, `Критический`, `P0–P4`), поддерживает выбор листа Excel (`POST /api/v1/projects/:projectId/import/xlsx/preview`), режим **«собрать все строки в один чек-лист»**, доклейку лишних колонок файла в описание и разбиение многострочных шагов.
  - На шаге 3 пользователь может редактировать названия, типы (`кейс`/`чек-лист`), папки, приоритеты и шаги прямо перед сохранением в БД.
- **Email-приглашения, активация аккаунта, сброс и смена пароля (`multi-user`):**
  - Миграция [`004_auth_tokens.ts`](apps/server/src/db/migrations/004_auth_tokens.ts) для хранения одноразовых SHA-256 токенов (`invite`, `password_reset`) и встроенный SMTP-клиент [`mailService.ts`](apps/server/src/services/mailService.ts) (SMTPS / STARTTLS / AUTH PLAIN & LOGIN без внешних зависимостей) с автоматическим fallback на копируемые одноразовые ссылки в закрытых сетях без SMTP.
  - Админские маршруты приглашения и управления доступом (`POST /api/v1/users/invite`, `POST /api/v1/users/:id/resend-invite`, `POST /api/v1/users/:id/reset-link`) и публичные/пользовательские маршруты (`/api/v1/auth/token-info`, `/api/v1/auth/activate`, `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`, `/api/v1/auth/change-password`) с отзывом старых сессий и защитой от перебора email.
  - В [`AuthPage.tsx`](apps/web/src/pages/AuthPage.tsx) добавлены экраны `/activate`, `/reset-password` и «Забыли пароль?»; в [`SettingsPage.tsx`](apps/web/src/pages/SettingsPage.tsx) добавлена форма самостоятельной смены пароля и панель приглашений/ссылок с индикатором статуса SMTP.
- **Защита продакшн-контура и комплект корпоративного развёртывания (`deploy/`):**
  - Добавлен [`LoginLockoutGuard`](apps/server/src/auth/loginGuard.ts) для защиты `/api/v1/auth/login` и `/api/v1/auth/ldap/login` от перебора паролей (`LOGIN_MAX_ATTEMPTS`, `LOGIN_LOCKOUT_MINUTES`, ответ `429` с `Retry-After`) и записи событий `auth.login_failed` / `auth.login_ldap_failed` в аудит с IP и `User-Agent`.
  - Включён глобальный rate-limit API (`RATE_LIMIT_MAX=300/мин`, с исключением `/api/v1/health`), поддержка `TRUST_PROXY`, усилены заголовки Helmet (`HSTS` при `COOKIE_SECURE=true`, `Referrer-Policy: same-origin`, CSP `frame-ancestors 'none'`).
  - Добавлена проверка `assertSafeProductionConfig` при старте сервера, блокирующая случайный запуск `single-user` на `0.0.0.0` в `NODE_ENV=production`.
  - Добавлены готовые шаблоны корпоративного развёртывания: [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml), [`deploy/Caddyfile`](deploy/Caddyfile), [`deploy/nginx.conf.example`](deploy/nginx.conf.example) и [`deploy/.env.prod.example`](deploy/.env.prod.example); обновлён [`docs/INSTALLATION.md`](docs/INSTALLATION.md).
- **Гранулярный RBAC по ролям (`admin`, `lead`, `tester`, `viewer`):**
  - `lead`: создание, редактирование, глубокое клонирование проектов (`POST /api/v1/projects/:id/copy`), удаление проектов и управление доступом `viewer` к проектам (`GET/PUT /api/v1/projects/:id/members`).
  - `tester`: видит все проекты и может редактировать их содержимое и метаданные (`projects.edit`), но без права создания/клонирования/удаления проектов и окончательной очистки корзины.
  - `viewer`: видит только назначенные ему проекты (`project_members`), защищён на всех read/export маршрутах (`403` на чужие проекты) и может отмечать прохождение тестов в **Runner** в локальной песочнице без сохранения записей в TMS.
- **Двусторонний цикл ре-теста с YouTrack и Jira:**
  - Поиск задач в YouTrack / Jira (`POST /api/v1/projects/:projectId/integrations/search-issues`) и создание прогона ре-теста из выбранных багов (`POST /api/v1/projects/:projectId/runs/from-tracker`) через кнопку **«Взять на ре-тест из трекера»** на странице прогонов.
  - Обновление статуса тикета обратно в YouTrack (`POST /api/commands`) и Jira (`transitions` + `comment`) прямо из карточки **Runner** кнопкой **«Статус в трекере»** (`POST /api/v1/issues/:issueLinkId/status`).
  - Улучшен [`YouTrackAdapter`](apps/server/src/services/trackers/youtrackAdapter.ts): нормализация `baseUrl`, резервный поиск проекта без админ-прав и подробные тексты ошибок от API трекера.

### Улучшено (Changed)
- **Навигация библиотеки тестов:** боковая панель разделена на блок **«ОБЗОР»** (`Все элементы`, `Без раздела`) и дерево **«ПАПКИ (РАЗДЕЛЫ)»** с кнопкой **`+ Раздел`**.
- **Информативность и валидация форм:** добавлены примеры и подсказки для кода проекта (`WEB, SHOP_API, TEST-PRJ`), email и пароля; ошибки валидации сервера (`400`) локализованы на клиенте и сохраняют исходные `rawDetails`.
- **Docker-сборка:** добавлен `@types/node` в `@testfed/shared` для корректной сборки `Buffer` в контейнере.
- **Информативные ошибки валидации и сети:**
  - Явные сообщения об ошибках в полях (включая мгновенную подсказку, если код проекта введён с пробелом или недопустимыми символами), централизованный `formatError` с понятным уведомлением при недоступности сервера.
- **Понятность подписей и форм (UX-полировка):**
  - На экране проектов и прогонов скрываются дублирующие кнопки **«+ Новый проект»** / **«+ Новый прогон»**, когда форма создания уже открыта или отображается пустой экран онбординга.
  - Исправлен регистр плейсхолдера в поле кода проекта (`placeholder:normal-case`), уточнены подписи и подсказки во всех формах (проекты, тест-кейсы, импорт, прогоны, Runner и интеграции YouTrack/Jira) на RU и EN; кнопки экспорта сгруппированы в единый блок **«Экспорт: CSV | JSON | MD | XLSX»**.

---

## [0.4.0] — 2026-11-28

### Добавлено (Added)
- **Экспорт и импорт Excel (`.xlsx`):**
  - Маршруты `GET /api/v1/projects/:projectId/export/xlsx` и `POST /api/v1/projects/:projectId/import/xlsx` на базе `exceljs` с защитой от инъекции формул (`sanitizeCsvCell`), проверкой ZIP-сигнатуры, лимитом размера (`CSV_MAX_MB`) и поддержкой режимов `create` / `upsert`.
  - В библиотеке тестов добавлена кнопка экспорта **XLSX**, а в модальном окне импорта появилась вкладка **XLSX**.
- **История версий (ревизий) тест-кейсов и чек-листов:**
  - Миграция БД [`003_item_revisions.ts`](apps/server/src/db/migrations/003_item_revisions.ts) (`test_item_revisions`), сервис [`revisionService.ts`](apps/server/src/services/revisionService.ts) и маршруты `GET /api/v1/items/:itemId/revisions` и `POST /api/v1/items/:itemId/revisions/:revisionId/restore`.
  - В редакторе тест-кейса/чек-листа добавлена вкладка **«История версий»** с просмотром изменений по версиям и откатом к выбранной ревизии через `ConfirmModal`.
- **Корпоративный SSO (OIDC + LDAP / Active Directory) для `multi-user`:**
  - Поддержка **OIDC Authorization Code + PKCE** (`GET /api/v1/auth/oidc/login`, `GET /api/v1/auth/oidc/callback`) с проверкой подписи `id_token` по JWKS (`RS256` / `PS256` / `ES256`), `state` и `nonce`.
  - Поддержка **LDAP / Active Directory** (`POST /api/v1/auth/ldap/login`) на базе `ldapts` с экранированием фильтров по RFC 4515 и JIT-созданием учётных записей с ролью `SSO_DEFAULT_ROLE`.
  - На экране входа ([`AuthPage.tsx`](apps/web/src/pages/AuthPage.tsx)) динамически отображаются кнопки входа через настроенные корпоративные провайдеры.

### Безопасность (Security)
- Защита OIDC-потока с помощью подписанной `httpOnly` cookie (`testfed_oidc_tx`), PKCE (`S256`) и обязательной проверки `iss`, `aud`, `exp`, `nonce`.
- Защита от LDAP Injection (RFC 4515 escaping) и блокировка входа отключённых пользователей (`403` / `sso_error=disabled`).

---

## [0.3.0] — 2026-11-28

### Добавлено (Added)
- **Вложения (скриншоты и логи) на локальном диске (`LocalDiskStorage`):**
  - Миграция БД [`002_attachments.ts`](apps/server/src/db/migrations/002_attachments.ts) и настраиваемый лимит размера файла `ATTACHMENT_MAX_MB` (по умолчанию `5` МБ).
  - Загрузка, превью изображений, скачивание логов/файлов и удаление через `ConfirmModal` прямо в **Runner** и редакторе тест-кейса/чек-листа.
- **Атомарное обновление чек-листов (`subItemPatch`):** серверное слияние и оптимистичное обновление UI при быстрых последовательных кликах по пунктам чек-листа в **Runner**.
- **Экспорт и импорт JSON (`testfed-json` v1) и экспорт Markdown (`.md`):**
  - В библиотеке тестов добавлены кнопки экспорта **JSON** и **MD**, а в модальном окне импорта появилась вкладка **JSON** (поддержка режимов `create` и `upsert`).
- **Автономный HTML/PDF-отчёт по прогону:**
  - Новый маршрут `GET /api/v1/runs/:runId/report/html` и кнопка **«HTML / PDF отчёт»** в списке прогонов и шапке **Runner**. Полностью автономный HTML без внешних ресурсов, готовый к печати и сохранению в PDF (`@media print`).

### Безопасность (Security)
- Белый список безопасных MIME-типов для вложений (`PNG`, `JPEG`, `WebP`, `GIF`, `TXT`, `JSON`, `CSV`, `PDF`, `ZIP`) — блокировка `SVG` и `HTML` (защита от XSS), заголовок `X-Content-Type-Options: nosniff` и `Content-Disposition: attachment` для не-изображений.
- Строгое HTML-экранирование всех пользовательских данных в HTML-отчёте по прогону (`escapeHtml`) при полном отсутствии внешних URL.

---

## [0.2.1] — 2026-11-27

### Добавлено (Added)
- **Гранулярный RBAC по ролям (`admin`, `lead`, `tester`, `viewer`):**
  - `lead`: создание, редактирование, глубокое клонирование проектов (`POST /api/v1/projects/:id/copy`), удаление проектов и управление доступом `viewer` к проектам (`GET/PUT /api/v1/projects/:id/members`).
  - `tester`: видит все проекты и может редактировать их содержимое и метаданные (`projects.edit`), но без права создания/клонирования/удаления проектов и окончательной очистки корзины.
  - `viewer`: видит только назначенные ему проекты (`project_members`), защищён на всех read/export маршрутах (`403` на чужие проекты) и может отмечать прохождение тестов в **Runner** в локальной песочнице без сохранения записей в TMS.
- **Двусторонний цикл ре-теста с YouTrack и Jira:**
  - Поиск задач в YouTrack / Jira (`POST /api/v1/projects/:projectId/integrations/search-issues`) и создание прогона ре-теста из выбранных багов (`POST /api/v1/projects/:projectId/runs/from-tracker`) через кнопку **«Взять на ре-тест из трекера»** на странице прогонов.
  - Обновление статуса тикета обратно в YouTrack (`POST /api/commands`) и Jira (`transitions` + `comment`) прямо из карточки **Runner** кнопкой **«Статус в трекере»** (`POST /api/v1/issues/:issueLinkId/status`).
  - Улучшен [`YouTrackAdapter`](apps/server/src/services/trackers/youtrackAdapter.ts): нормализация `baseUrl`, резервный поиск проекта без админ-прав и подробные тексты ошибок от API трекера.

### Улучшено (Changed)
- **Навигация библиотеки тестов:** боковая панель разделена на блок **«ОБЗОР»** (`Все элементы`, `Без раздела`) и дерево **«ПАПКИ (РАЗДЕЛЫ)»** с кнопкой **`+ Раздел`**.
- **Информативность и валидация форм:** добавлены примеры и подсказки для кода проекта (`WEB, SHOP_API, TEST-PRJ`), email и пароля; ошибки валидации сервера (`400`) локализованы на клиенте и сохраняют исходные `rawDetails`.
- **Docker-сборка:** добавлен `@types/node` в `@testfed/shared` для корректной сборки `Buffer` в контейнере.
- **Информативные ошибки валидации и сети:**
  - Явные сообщения об ошибках в полях (включая мгновенную подсказку, если код проекта введён с пробелом или недопустимыми символами), централизованный `formatError` с понятным уведомлением при недоступности сервера.
- **Полировка UI/UX для первого знакомства с продуктом:**
  - Заменены все системные `window.prompt()` на единое модальное окно [`PromptModal`](apps/web/src/components/PromptModal.tsx) (создание и переименование разделов, быстрый запуск прогона).
  - Добавлены онбординг-подсказки и понятные пустые состояния: стартовые 3 шага на экране проектов, подсказка о разнице между тест-кейсом и чек-листом в пустой библиотеке, объяснение снапшотов на пустом экране прогонов.
  - В импорте CSV добавлена кнопка **«Вставить пример CSV»** для мгновенной проверки формата в 1 клик, а сводка импорта полностью локализована.
  - В **Runner** добавлены: хлебные крошки, процент выполнения прогона, кнопка **«Следующий непройденный →»**, подтверждение **«Сохранено ✓»** при сохранении комментария и локализованные кнопки чек-листа (`ОК / Ошибка / Блок / Пропуск`).
  - В **Настройках** добавлены явные подписи ко всем полям форм интеграций и пользователей, а также пояснение про `single-user` режим.
- **Полная локализация RU / EN:** переведены приоритеты, статусы элементов, автоматизация, роли RBAC, фильтры и статистика прогонов.

---

## [0.2.0] — 2026-11-27

### Добавлено (Added)
- **Живые интеграции с YouTrack и Jira (Server/Data Center и Cloud):**
  - Настройка интеграций по проектам в «Настройках» (`Lead`/`Admin`), проверка подключения (`Test`) и безопасное шифрование токенов на сервере (`AES-256-GCM`).
  - Создание бага в 1 клик прямо из карточки в **Runner** (с автозаполнением шагов, чек-листа, окружения и фактического результата).
  - Автоподтягивание и синхронизация статуса задачи (`Sync status`) с отображением статус-бейджей на карточке прогона.
  - Опциональный белый список хостов `INTEGRATION_ALLOWED_HOSTS` для защиты от SSRF.
- **Модалки подтверждения удаления (`ConfirmModal`):** обязательное подтверждение перед удалением проектов, разделов (сьютов), тест-кейсов, чек-листов, окончательным удалением из корзины (`Purge`), удалением прогонов, интеграций и отвязкой багов.

### Исправлено (Fixed)
- Исправлена вёрстка строки шагов в редакторе тест-кейса (убрано наложение кнопок `↑ ↓` на поле «Ожидаемый результат») и убран дубликат знака `+` в кнопках добавления шага и пункта чек-листа.

---

## [0.1.0] — 2026-11-27 (MVP Prototype)

Первый рабочий релиз self-hosted TMS с веб-интерфейсом и полным циклом управления тест-кейсами, чек-листами, CSV и прогонами.

### Добавлено (Added)
- **Архитектура и автономность:**
  - Монорепозиторий на TypeScript (`packages/shared`, `apps/server`, `apps/web`), единый production-процесс Fastify (API + раздача SPA-фронтенда на одном порту).
  - Полная автономность: 0 обязательных внешних облаков, шрифтов или CDN (подходит для закрытых сетей).
- **Двухрежимный слой БД (Kysely):**
  - **SQLite** (`better-sqlite3`, режим `WAL`, `PRAGMA foreign_keys = ON`) для локального запуска и малых команд.
  - **PostgreSQL** (`pg` Pool) через переменную `DATABASE_URL` для развёртывания на серверах компании и горизонтального масштабирования.
  - Кросс-БД миграции для всех 15 таблиц домена и абстракция `StorageAdapter` (`LocalDiskStorage`).
- **Аутентификация, RBAC и аудит:**
  - Режимы `single-user` (автоматический вход под `Local Admin` на `127.0.0.1`) и `multi-user` (первичная настройка администратора, вход по email/паролю, stateless-сессии в БД).
  - Ролевая модель (`admin`, `lead`, `tester`, `viewer`) и журнал событий `audit_events`.
- **Библиотека тестов:**
  - Проекты с автоматической нумерацией кодов (`KEY-1`, `KEY-2`, …).
  - Иерархическое дерево сьютов с защитой от циклов и **рекурсивным копированием веток**.
  - Единая модель `test_items`: **тест-кейсы** (предусловия + упорядоченные шаги) и **чек-листы** (секции, быстрый ввод по `Enter`, **массовая вставка строками**).
  - Глубокое копирование кейсов/чек-листов, теги, поиск и фильтрация, **корзина** (мягкое удаление, восстановление и `purge` для `lead`/`admin`).
- **Импорт и экспорт CSV:**
  - RFC 4180 парсер/генератор с `UTF-8 BOM` (корректное открытие кириллицы в Excel), автоопределением `,`/`;`, авто-маппингом заголовков **TestRail** и **Qase**, dry-run предпросмотром и режимами `create` / `upsert` по `code`.
- **Прогоны (Test Runs) и Runner:**
  - Создание прогонов с сохранением **иммутабельных JSON-снапшотов** (редактирование и удаление исходных кейсов не искажает историю прогонов).
  - Автоматический расчёт общего статуса чек-листа по отметкам его пунктов (`computeChecklistStatus`), фиксация фактического результата/комментария, закрытие/переоткрытие прогона и ручная привязка ссылок на баги (`YouTrack`, `Jira`, `Redmine`, `URL`).
- **Адаптивный веб-интерфейс (RU / EN):**
  - 5 экранов (Проекты, Библиотека, Редактор, Прогоны + мобильный Runner, Настройки) на React 19 + Vite + Tailwind CSS + Lucide, с переключателем языка **`RU` / `EN`** в шапке.
- **Развёртывание и проверка:**
  - Multi-stage `Dockerfile` и `docker-compose.yml` (профили SQLite и PostgreSQL, лимит `512m` RAM).
  - 6 наборов автотестов (19 тестов) и нагрузочный бенчмарк на 5 000 записей (`pnpm benchmark`).

### Безопасность (Security)
- Хеширование паролей встроенным `crypto.scrypt` с индивидуальной солью и `timingSafeEqual`.
- Cookie-сессии `HttpOnly; SameSite=Lax`, проверка `Origin` от CSRF, rate-limit на эндпоинты авторизации, жёсткий CSP `default-src 'self'`.
- Защита от CSV Injection (`=`, `+`, `-`, `@`), защита от path traversal в `LocalDiskStorage`, подтверждено 0 внешних сетевых запросов в браузере.

### Исправлено (Fixed)
- — *(первоначальный MVP-релиз)*.

### Удалено (Removed)
- — *(первоначальный MVP-релиз)*.
