# Установка, настройка и эксплуатация Testfed

> **Актуально для версии:** `v1.0.0` (GA)
> Документ обновляется при каждом изменении параметров запуска, переменных окружения или инфраструктуры.

---

## 1. Системные требования

### Аппаратные ресурсы
| Сценарий | CPU | RAM | Диск | База данных |
|---|---|---|---|---|
| **Личное использование (Solo)** | 1 vCPU | 512 МБ | от 200 МБ | SQLite (`./data/tms.db`) |
| **Малая команда (5–25 чел.)** | 1–2 vCPU | 512 МБ – 1 ГБ | 1–5 ГБ | SQLite или PostgreSQL |
| **Компания (50–500+ чел.)** | 2+ vCPU (возможны реплики) | 1–2 ГБ на реплику | от 10 ГБ | PostgreSQL 15/16+ |

### Поддерживаемые платформы
- **Сервер / локальная машина:** macOS (Intel / Apple Silicon), Linux (Ubuntu, Debian, Alpine, RHEL/CentOS), Windows 10/11 (нативно или WSL2).
- **Клиенты (веб-браузеры):** любой современный браузер на **Windows, macOS, Linux, iOS (Safari/Chrome) и Android (Chrome/Firefox)**.

### Необходимое ПО
- **Для запуска из исходников:** **Node.js 22 LTS+** (проверено на `23.11.0`) и **pnpm 10+**. Для сборки нативного модуля `better-sqlite3` при отсутствии предсобранного бинарника нужны стандартные инструменты компиляции (`xcode-select --install` на macOS, `python3 make g++` на Linux).
- **Для серверного запуска в контейнере:** **Docker Engine** и **Docker Compose v2**.

---

## 2. Подготовка окружения

Проверьте установленные версии:
```bash
node -v   # ожидается v22+ / v23+
pnpm -v   # ожидается 10+
```

Если `pnpm` ещё не установлен:
```bash
corepack enable
corepack prepare pnpm@10.12.4 --activate
```

> **Работа в закрытом контуре (air-gapped):** готовое запущенное приложение **не делает ни одного внешнего сетевого запроса** (все скрипты, стили и иконки встроены в сборку). Для развёртывания в сети без доступа к `registry.npmjs.org` соберите Docker-образ на машине с доступом в интернет (`docker save -o testfed.tar ...` → `docker load -i testfed.tar`) либо перенесите собранный проект вместе с `node_modules`.

---

## 3. Сценарий 1: Локальный запуск (Solo, SQLite)

Самый быстрый способ для личных проектов на вашем компьютере.

```bash
# 1. Установка зависимостей
pnpm install

# 2. Сборка shared, веб-интерфейса и сервера
pnpm build

# 3. Запуск production-сервера
pnpm start
```

Откройте в браузере: **`http://127.0.0.1:3000`**.
- По умолчанию используется `AUTH_MODE=single-user` — вход выполняется автоматически под `Local Admin`.
- Все данные сохраняются в локальный файл `./data/tms.db` (в режиме SQLite WAL).

### Доступ с мобильного телефона по Wi-Fi
По умолчанию сервер слушает только `127.0.0.1` (защита от случайного доступа из публичных сетей). Чтобы открыть Testfed со смартфона в домашней или офисной сети:
```bash
HOST=0.0.0.0 pnpm start
```
Узнайте локальный IP вашего ПК (`ipconfig getifaddr en0` на macOS, `hostname -I` на Linux, `ipconfig` на Windows) и откройте `http://<ВАШ_IP>:3000` в браузере телефона.

### Режим разработки (Hot Reload)
Для доработки кода запустите в двух терминалах:
```bash
pnpm dev:server   # Fastify API на порту 3000
pnpm dev:web      # Vite UI на порту 5173 с прокси /api -> 3000
```

---

## 4. Сценарий 2: Сервер компании (Docker Compose)

> **Важно:** выполняйте команды `docker compose` **из корневого каталога репозитория** (`cd Testfed`), где находится `docker-compose.yml`. Для остановки стека используйте `docker compose down` (данные в томе сохранятся).

### Вариант А — Профиль SQLite (малая команда, до 25 человек)
```bash
cd Testfed
docker compose up -d --build
```
Сервис поднимется на порту `3000` в режиме `AUTH_MODE=multi-user`, с ограничением памяти `512m` и постоянным томом `testfed_data` для БД.

### Вариант Б — Профиль PostgreSQL (компания, высокая нагрузка)
```bash
cd Testfed
docker compose --profile postgres up -d --build
```
При желании переопределите реквизиты БД через переменные окружения или `.env`:
```bash
POSTGRES_USER=tms_user POSTGRES_PASSWORD=StrongSecretPassword POSTGRES_DB=tms docker compose --profile postgres up -d --build
```

### Первичная настройка администратора
1. Откройте `http://<IP_сервера>:3000` — откроется форма создания первого администратора (`AUTH_MODE=multi-user`).
2. **Автоматический (headless) способ:** передайте в окружение `ADMIN_EMAIL`, `ADMIN_PASSWORD` и `ADMIN_NAME` при первом старте — учётная запись создастся автоматически, если таблица `users` пуста.

### Горизонтальное масштабирование
Сервер Testfed полностью **stateless** (сессии хранятся в PostgreSQL, а не в памяти процесса). Для нагрузки 50–500+ пользователей достаточно запустить 2+ реплики контейнера с общим `DATABASE_URL=postgres://...` за балансировщиком (Nginx / Caddy / HAProxy).

---

## 4.1. Рекомендуемый корпоративный запуск по HTTPS (`deploy/`)

Для развёртывания на сервере компании с выходом в корпоративную сеть или интернет используйте готовый комплект в каталоге [`deploy/`](../deploy/docker-compose.prod.yml):
- **PostgreSQL 16** и **Testfed** работают во внутренней Docker-сети и **не публикуют порты `3000`/`5432` наружу**.
- Наружу открыты только порты `80` и `443` через **Caddy** (автоматический TLS-сертификат Let's Encrypt или внутренний CA).
- Включены `AUTH_MODE=multi-user`, `COOKIE_SECURE=true` (HSTS + Secure cookies), `TRUST_PROXY=true`, глобальный rate-limit и защита от подбора пароля.

```bash
# 1. Скопируйте шаблон переменных и заполните доменом и секретами
cp deploy/.env.prod.example deploy/.env
# Сгенерируйте стойкие ключи:
#   openssl rand -hex 24   -> POSTGRES_PASSWORD
#   openssl rand -hex 32   -> ENCRYPTION_KEY

# 2. Запустите стек (PostgreSQL + Testfed + Caddy HTTPS)
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d --build
```

Если в компании уже используется **Nginx**, возьмите готовый шаблон [`deploy/nginx.conf.example`](../deploy/nginx.conf.example).

### Чек-лист безопасности для корпоративного сервера
1. **Обязательно `AUTH_MODE=multi-user`:** при `NODE_ENV=production` и публичном `HOST=0.0.0.0` сервер автоматически откажется запускаться в режиме `single-user`, чтобы не оставить базу открытой без пароля.
2. **HTTPS и `COOKIE_SECURE=true` + `TRUST_PROXY=true`:** при `COOKIE_SECURE=true` сервер включает HSTS (`max-age=31536000`) и флаг `Secure` для cookie-сессий, а `TRUST_PROXY=true` позволяет точно логировать реальный IP клиента в `audit_events`.
3. **Защита от перебора паролей и DDoS:** по умолчанию включены `LOGIN_MAX_ATTEMPTS=5` (блокировка на `LOGIN_LOCKOUT_MINUTES=15` минут по паре `логин + IP`, код `429` и заголовок `Retry-After`) и `RATE_LIMIT_MAX=300` запросов/мин на IP. Неудачные попытки входа (`auth.login_failed`, `auth.login_ldap_failed`) пишутся в аудит с IP и `User-Agent`.
4. **Ограничение SSRF для трекеров:** задайте `INTEGRATION_ALLOWED_HOSTS=youtrack.company.com,jira.company.com`, чтобы запретить запросы к другим хостам из настроек интеграции. Для YouTrack используйте постоянный токен (`perm:...`) с правами на чтение проектов/полей и создание задач; обязательные кастомные поля проекта (`System` и др.) Testfed подгружает автоматически при создании бага.
5. **Сетевой доступ (VPN / Firewall):** ограничьте доступ к портам `80/443` корпоративным VPN или подсетью офиса, а порт БД (`5432`) никогда не публикуйте в сеть.

### Production-деплой с автоматическим HTTPS (`docker-compose.prod.yml`)
Для командного сервера используйте готовый продакшн-стек (PostgreSQL 16 + `AUTH_MODE=multi-user` + Caddy 2 авто-HTTPS + ежедневные автобэкапы):
1. Скопируйте [`.env.prod.example`](../.env.prod.example) в `.env` и заполните `TESTFED_DOMAIN`, `APP_BASE_URL`, `POSTGRES_PASSWORD` и `ENCRYPTION_KEY`.
2. Запустите стек:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Для автобэкапов с ротацией используются переменные `BACKUP_SCHEDULE_HOURS` (по умолчанию `24`), `BACKUP_RETENTION_COUNT` (по умолчанию `14`) и `BACKUP_DIR` (или CLI `pnpm backup -- --rotate`).

---

## 5. Сценарий 3: Linux-сервер без Docker (`systemd` + Nginx)

1. Соберите проект:
   ```bash
   pnpm install && pnpm build
   ```
2. Создайте `/opt/testfed/.env` на базе [`.env.example`](../.env.example):
   ```dotenv
   NODE_ENV=production
   HOST=127.0.0.1
   PORT=3000
   AUTH_MODE=multi-user
   DATA_DIR=/var/lib/testfed
   DATABASE_URL=postgres://testfed:secret@127.0.0.1:5432/testfed
   COOKIE_SECURE=true
   CSV_MAX_MB=10
   ```
3. Создайте unit `/etc/systemd/system/testfed.service`:
   ```ini
   [Unit]
   Description=Testfed TMS
   After=network.target postgresql.service

   [Service]
   Type=simple
   User=testfed
   WorkingDirectory=/opt/testfed
   EnvironmentFile=/opt/testfed/.env
   ExecStart=/usr/bin/node /opt/testfed/apps/server/dist/index.js
   Restart=on-failure
   RestartSec=5

   [Install]
   WantedBy=multi-user.target
   ```
4. Включите сервис:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now testfed
   ```
5. В Nginx (под HTTPS) обязательно пробрасывайте заголовок `Host` (нужен для CSRF-проверки `Origin`):
   ```nginx
   location / {
       proxy_pass http://127.0.0.1:3000;
       proxy_set_header Host $http_host;
       proxy_set_header X-Forwarded-Proto $scheme;
       proxy_set_header X-Real-IP $remote_addr;
   }
   ```

---

## 6. Справочник переменных окружения (`.env`)

| Переменная | По умолчанию | Описание |
|---|---|---|
| `PORT` | `3000` | HTTP-порт сервиса |
| `HOST` | `127.0.0.1` | Сетевой интерфейс (`0.0.0.0` для доступа извне) |
| `AUTH_MODE` | `single-user` | `single-user` (без входа) или `multi-user` (логин + RBAC) |
| `DATA_DIR` | `./data` | Директория для SQLite БД и локальных файлов |
| `DATABASE_URL` | *(пусто)* | Пусто / `sqlite:<путь>` / `:memory:` → SQLite; `postgres://...` → PostgreSQL |
| `CSV_MAX_MB` | `10` | Максимальный размер CSV при импорте (МБ, до `100`) |
| `ATTACHMENT_MAX_MB` | `5` | Максимальный размер одного вложения (скриншота/лога, МБ, до `50`) |
| `COOKIE_SECURE` | `false` | Установите `true`, если сервис работает за HTTPS |
| `SESSION_TTL_HOURS` | `168` | Время жизни cookie-сессии в часах (по умолчанию 7 дней) |
| `ADMIN_EMAIL` | *(пусто)* | Email для автосоздания первого админа в `multi-user` |
| `ADMIN_PASSWORD` | *(пусто)* | Пароль для автосоздания первого админа в `multi-user` |
| `ADMIN_NAME` | `Admin` | Отображаемое имя автосоздаваемого админа |
| `ENCRYPTION_KEY` | *(пусто)* | Мастер-ключ шифрования токенов интеграций (`AES-256-GCM`); если пусто, ключ автосоздаётся в `${DATA_DIR}/.master.key` |
| `INTEGRATION_ALLOWED_HOSTS` | *(пусто)* | Необязательный белый список хостов через запятую для YouTrack/Jira (защита от SSRF) |
| `SSO_DEFAULT_ROLE` | `tester` | Роль при автосоздании (JIT) пользователей через OIDC / LDAP |
| `OIDC_ISSUER_URL`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI` | *(пусто)* | Настройки провайдера OpenID Connect (PKCE) для `multi-user` |
| `LDAP_URL`, `LDAP_BASE_DN`, `LDAP_BIND_DN`, `LDAP_BIND_PASSWORD`, `LDAP_USER_FILTER` | *(пусто)* | Настройки корпоративного LDAP / Active Directory для `multi-user` |
| `TRUST_PROXY` | `false` | Установите `true` при работе за Caddy / Nginx для корректного чтения `X-Forwarded-For` |
| `RATE_LIMIT_MAX` | `300` | Глобальный лимит API-запросов в минуту на IP (`0` отключает ограничение; `/api/v1/health` не ограничивается) |
| `LOGIN_MAX_ATTEMPTS` | `5` | Число неудачных попыток входа до временной блокировки (`0` отключает блокировку) |
| `LOGIN_LOCKOUT_MINUTES` | `15` | Длительность блокировки входа после превышения `LOGIN_MAX_ATTEMPTS` (в минутах) |
| `ALLOW_INSECURE_SINGLE_USER` | `false` | Аварийный флаг, разрешающий `single-user` на `0.0.0.0` при `NODE_ENV=production` |
| `APP_BASE_URL` | *(пусто)* | Публичный URL сервиса (например, `https://tms.company.com`) для deep links в багах YouTrack/Jira, уведомлениях `run.closed`, ссылок активации и сброса пароля |
| `BACKUP_DIR` | `${DATA_DIR}/backups` | Каталог для фоновых автобэкапов и команды `pnpm backup -- --rotate` |
| `BACKUP_SCHEDULE_HOURS` | `0` | Интервал автоматических фоновых ZIP-бэкапов в часах (`0` — выключено; в `docker-compose.prod.yml` по умолчанию `24`) |
| `BACKUP_RETENTION_COUNT` | `14` | Количество последних ZIP-архивов, сохраняемых при ротации |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | *(пусто)* / `587` / `false` | Настройки корпоративного SMTP-сервера для отправки писем активации и сброса пароля. Если `SMTP_HOST` пуст, ссылки создаются для ручного копирования в UI |
| `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | *(пусто)* | Логин, пароль и адрес отправителя (`Testfed <no-reply@testfed.local>`) |
| `SMTP_TLS_REJECT_UNAUTHORIZED` | `true` | Проверка TLS-сертификата SMTP (`false` только для внутренних самоподписанных сертификатов) |
| `INVITE_TTL_HOURS`, `RESET_TTL_MINUTES` | `72` / `60` | Срок действия одноразовой ссылки приглашения (часы) и сброса пароля (минуты) |

---

## 7. Проверка, резервное копирование и обновление

### Проверка работоспособности и тесты
```bash
curl http://127.0.0.1:3000/api/v1/health
# Ответ: {"status":"ok","version":"1.0.0","dbDialect":"sqlite","authMode":"single-user"}
# Спецификация OpenAPI 3.1: curl http://127.0.0.1:3000/api/v1/openapi.json

pnpm typecheck          # проверка TypeScript
pnpm test               # все unit- и интеграционные тесты
pnpm test:e2e           # функциональные браузерные E2E-тесты Playwright (CI Onboarding)
pnpm test:visual        # эталонные скриншотные тесты Playwright (Desktop / Tablet / Mobile)
pnpm test:visual:update # обновление эталонных скриншотов после изменений дизайна
pnpm benchmark          # нагрузочный тест на 5 000 кейсов и чек-листов
```

### Подключение CI-загрузчика Playwright (`uploader.mjs` / прямой `curl`)
Сервер раздаёт встроенный скрипт без зависимостей по адресу `GET /api/v1/automation/uploader.mjs` (также можно отправлять сырой `playwright-report.json` напрямую через `POST /api/v1/projects/:projectId/automation/ingest` с заголовком `Authorization: Bearer $TESTFED_API_TOKEN`). При использовании `uploader.mjs` поддерживаются переменные:
| Переменная | Обязательна | Описание |
|---|---|---|
| `TESTFED_URL` | Да | Базовый URL сервера Testfed (например, `https://tms.company.com`) |
| `TESTFED_PROJECT_ID` | Да | UUID проекта в Testfed |
| `TESTFED_API_TOKEN` | Да | Проектный API-токен (`tf_...`), созданный в **Настройки → CI / Авто-тесты** |
| `TESTFED_REPORT_PATH` | Нет | Путь к JSON-отчёту Playwright (по умолчанию `./playwright-report.json`) |
| `TESTFED_RUN_ID` | Нет | UUID ручного тест-прогона для автоматической синхронизации результатов |
| `TESTFED_OVERWRITE_MANUAL` | Нет | `1` / `true` — перезаписывать ли ручные вердикты QA (по умолчанию `false`, Вариант A) |
| `TESTFED_AUTO_MARK` | Нет | `1` / `true` — автоматически помечать сматченные тесты как `Automated` |

### Резервное копирование
- **Полный ZIP-бэкап одной командой, по расписанию или из UI:**
  - В веб-интерфейсе: **Настройки → Резервное копирование (Бэкап) → «Скачать полный бэкап (.zip)»** (доступно `admin`).
  - В терминале (включает консистентный снимок SQLite через `.backup()`, или `database.sql` через `pg_dump` + JSON-экспорты для PostgreSQL, каталог `uploads/` и `manifest.json`):
    ```bash
    pnpm backup
    # с указанием пути:
    pnpm backup ./backups/my-backup.zip
    # с сохранением в BACKUP_DIR и ротацией старых архивов (хранит BACKUP_RETENTION_COUNT):
    pnpm backup -- --rotate
    ```
  - **Автоматические бэкапы по расписанию:** задайте `BACKUP_SCHEDULE_HOURS=24` и `BACKUP_RETENTION_COUNT=14` — сервер будет сам создавать ZIP-архив и удалять устаревшие копии.

### Автозапуск на macOS (`launchd` LaunchAgent)
Для постоянной фоновой работы на Mac можно использовать `~/Library/LaunchAgents/com.testfed.server.plist`:
```bash
launchctl list com.testfed.server                          # статус сервиса
launchctl kickstart -k "gui/$(id -u)/com.testfed.server"   # перезапуск после pnpm build
launchctl bootout "gui/$(id -u)/com.testfed.server"        # остановка и отключение автозапуска
```
Логи доступны в `~/Library/Logs/testfed.log` и `~/Library/Logs/testfed-error.log`.
- **SQLite** (ручной онлайн-бэкап без остановки сервера, учитывает WAL):
  ```bash
  sqlite3 ./data/tms.db ".backup ./backups/tms-$(date +%F).db"
  ```
- **PostgreSQL:**
  ```bash
  pg_dump "$DATABASE_URL" > "tms-$(date +%F).sql"
  ```
- **Вложения и ключ шифрования:** также включайте в резервную копию каталог `${DATA_DIR}/uploads` (загруженные скриншоты/логи) и файл `${DATA_DIR}/.master.key` (если переменная `ENCRYPTION_KEY` не задана явно).

### Обновление на новую версию
1. Сделайте резервную копию базы данных.
2. Обновите исходный код (`git pull`) и пересоберите (`pnpm install && pnpm build`) или выполните `docker compose up -d --build`.
3. При старте приложения миграции БД выполняются **автоматически**.
4. Сверьте новые переменные и изменения в [`CHANGELOG.md`](../CHANGELOG.md).

---

## 8. Решение частых проблем (Troubleshooting)

- **Ошибка `403 CSRF origin mismatch` при работе за Nginx/Caddy:** убедитесь, что прокси передаёт заголовок `Host` (`proxy_set_header Host $http_host;`), совпадающий с `Origin` браузера.
- **С телефона не открывается `http://<IP>:3000`:** проверьте, что сервер запущен с `HOST=0.0.0.0` и порт `3000` не заблокирован локальным файрволом (macOS Firewall / `ufw`).
- **Ошибка `413` при импорте большого CSV:** увеличьте `CSV_MAX_MB` в `.env` (например, `CSV_MAX_MB=25`) и перезапустите сервер.
- **Проблема со сборкой `better-sqlite3` на `pnpm install`:** в корневом [`package.json`](../package.json) уже прописан `onlyBuiltDependencies: ["better-sqlite3", "esbuild"]`. На Linux проверьте наличие `python3`, `make`, `g++`.
