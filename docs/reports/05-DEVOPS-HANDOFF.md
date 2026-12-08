# 5. Памятка для DevOps по развёртыванию Testfed

Универсальная инструкция для развёртывания **Testfed** (Test Management System, лицензия **MIT**) в инфраструктуре компании: в **Kubernetes** (под корпоративным VPN) или на выделенной **VM с Docker Compose**.

---

## 1. Архитектура и требования к контейнеру

- **Единый контейнер (`Node.js 26`):** сервер Fastify API и собранный SPA-фронтенд отдаются одним процессом на порту **`3000`**.
- **Исходный образ / сборка:** `Dockerfile` в корне репозитория (`node:26-bookworm-slim`, непривилегированный пользователь `testfed` с **UID/GID `1001`**).
- **Healthcheck / Probes:** `GET /api/v1/health` → возвращает `200 OK` JSON (`{"status":"ok","version":"1.0.0","dbDialect":"sqlite","authMode":"multi-user"}`).
- **База данных:**
  - **По умолчанию — SQLite** (`/data/tms.db`, WAL-режим, автоматические миграции при старте) — оптимально для пилота и команд до ~50 активных пользователей.
  - **Опционально — PostgreSQL 16** (переменная `DATABASE_URL=postgres://...`).
- **Ресурсы на 1 под (пилот):**
  - `requests`: `250m CPU` / `512Mi RAM`
  - `limits`: `1500m CPU` / `1536Mi RAM`

---

## 2. Вариант А — Развёртывание в Kubernetes (рекомендуется для контура под VPN)

Готовые шаблоны манифестов лежат в `deploy/k8s/`:
- `deploy/k8s/pvc.yaml` — том **`20Gi` (`ReadWriteOnce`)**, монтируется в `/data`.
- `deploy/k8s/configmap.yaml` — базовые переменные окружения (заменить `APP_BASE_URL` на внутренний домен).
- `deploy/k8s/secret.example.yaml` — шаблон секретов (в реальный `Secret` записать свой `ENCRYPTION_KEY`).
- `deploy/k8s/deployment.yaml` — `Deployment` с `livenessProbe` / `readinessProbe`, `fsGroup: 1001`, `runAsUser: 1001`.
- `deploy/k8s/service.yaml` — `ClusterIP` сервис на порт `80` → `3000`.
- `deploy/k8s/ingress.yaml` — `Ingress` с TLS, доменом и лимитом тела запроса.

### Критически важные правила для Kubernetes
1. **При использовании SQLite:** в `Deployment` должно быть строго **`replicas: 1`** и **`strategy.type: Recreate`**, чтобы при обновлении новый под не открывал файл `/data/tms.db` одновременно со старым.
2. **Права на том `/data`:** контейнер работает от `UID 1001`, поэтому в `podSecurityContext` обязательно оставить `fsGroup: 1001`.
3. **Лимит загрузки на Ingress:** для загрузки скриншотов, XLSX-импорта и CI-отчётов выставите `nginx.ingress.kubernetes.io/proxy-body-size: "20m"`.
4. **HTTPS и прокси:** терминируйте TLS на Ingress/балансировщике, пробрасывайте `X-Forwarded-Proto` / `X-Forwarded-For`, и оставьте `COOKIE_SECURE="true"` и `TRUST_PROXY="true"`.

---

## 3. Вариант Б — Развёртывание на VM через Docker Compose

Если в компании используется отдельная Linux-VM (2 vCPU, 2–4 ГБ RAM, 20+ ГБ SSD):
1. Скопируйте `.env.example` в `.env`, задайте `APP_BASE_URL`, `TESTFED_DOMAIN` и сгенерированный `ENCRYPTION_KEY`.
2. Запустите:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
   Caddy 2 автоматически поднимет HTTPS, а Testfed запустится на SQLite в volume `testfed_data`.
   Для запуска с PostgreSQL используйте профиль `--profile postgres`.

---

## 4. Секреты, бэкапы и изоляция команд

- **Обязательный секрет `ENCRYPTION_KEY`:** сгенерировать командой `openssl rand -hex 32` и хранить в Kubernetes Secret / Vault. **Не теряйте ключ:** им шифруются токены YouTrack/Jira и вебхуки в БД.
- **Автобэкапы:** при `BACKUP_SCHEDULE_HOURS=24` и `BACKUP_RETENTION_COUNT=14` Testfed ежедневно сохраняет полный снимок (`tms.db` + `uploads/`) в `/data/backups/testfed-backup-*.zip`. Рекомендуется дополнительно настроить выгрузку `/data/backups/` (или снапшоты PVC) во внешнее хранилище.
- **Изоляция нескольких отделов на одном сервере:** установите `STRICT_PROJECT_MEMBERSHIP="true"` — тогда новые пользователи с ролями `lead` и `tester` не будут видеть чужие проекты до явного добавления в проект.

---

## 5. Исходящая сеть (Egress) для интеграций

При закрытом контуре откройте поду исходящий доступ (и при необходимости перечислите хосты в `INTEGRATION_ALLOWED_HOSTS`) только к тем сервисам, которые реально используются:
- **Трекер багов:** корпоративный **YouTrack** или **Jira**.
- **Уведомления:** корпоративный **Mattermost / Slack** (или `api.telegram.org`, если разрешён Telegram).
- **CI/CD (опционально):** **GitHub / GitLab** для Pull Sync (или используйте push из пайплайнов через `scripts/testfed-playwright-upload.mjs`).
- **Почта и SSO (опционально):** корпоративный **SMTP** (без него ссылки-приглашения просто копируются в UI) и **OIDC / LDAP (AD)**.

---

## 6. Чек-лист приёмки после запуска (10 минут)

1. `GET https://<домен>/api/v1/health` возвращает `200 OK` с `"authMode": "multi-user"`.
2. Домен недоступен извне корпоративного VPN и открывается по HTTPS внутри VPN без ошибок TLS.
3. Регистрация первого пользователя (`admin`) и повторный вход работают корректно (cookie сохраняется).
4. После рестарта пода (`kubectl rollout restart deployment/testfed`) тестовый проект и загруженное вложение сохраняются.
5. Проверка подключения YouTrack/Jira и тестовое уведомление в Mattermost/Telegram из раздела «Настройки» проходят успешно.
