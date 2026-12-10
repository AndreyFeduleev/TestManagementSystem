# Testfed REST API Guide

Testfed предоставляет REST API (`/api/v1/...`) и машиночитаемую спецификацию **OpenAPI 3.1**:

```bash
curl -s http://localhost:3000/api/v1/openapi.json | jq .info
```

---

## Аутентификация

1. **Проектный API-токен (рекомендуется для CI):**
   Создаётся в **Настройки → CI / Авто-тесты (API-токены)** или в мастере **«Подключить / Загрузить CI»**.
   Передаётся в заголовке:
   ```
   Authorization: Bearer tf_xxxxxxxxxxxx
   ```
2. **Сессионная cookie (`testfed_session`)**: для браузерного UI и интерактивных клиентов (`POST /api/v1/auth/login`). В режиме `AUTH_MODE=single-user` запросы автоматически выполняются от имени `Local Admin`.

---

## Примеры интеграции с CI

### 1. Загрузка JUnit XML (Pytest, Jest, Vitest, Cypress, Go, Java)
```bash
curl -fsSL -X POST \
  "https://testfed.example.com/api/v1/projects/<PROJECT_ID>/automation/ingest?ciProvider=github&branch=main&buildNumber=42&autoMarkAutomated=1" \
  -H "Authorization: Bearer $TESTFED_API_TOKEN" \
  -H "Content-Type: application/xml" \
  --data-binary @junit-report.xml
```

### 2. Загрузка сырого Playwright JSON
```bash
npx playwright test --reporter=json > playwright-report.json
curl -fsSL -X POST \
  "https://testfed.example.com/api/v1/projects/<PROJECT_ID>/automation/ingest?ciProvider=github&branch=main" \
  -H "Authorization: Bearer $TESTFED_API_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @playwright-report.json
```

### 3. Загрузка Playwright со скриншотами и трейсами (без копирования скриптов)
```bash
TESTFED_URL="https://testfed.example.com" \
TESTFED_PROJECT_ID="<PROJECT_ID>" \
TESTFED_API_TOKEN="$TESTFED_API_TOKEN" \
TESTFED_REPORT_PATH="playwright-report.json" \
  curl -fsSL "$TESTFED_URL/api/v1/automation/uploader.mjs" | node
```

### 4. Загрузка Allure JSON (`*-result.json`)
```bash
curl -fsSL -X POST \
  "https://testfed.example.com/api/v1/projects/<PROJECT_ID>/automation/ingest?ciProvider=gitlab&title=Allure+Nightly" \
  -H "Authorization: Bearer $TESTFED_API_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @allure-result.json
```

---

## Полезные эндпоинты

| Метод и путь | Описание |
|---|---|
| `GET /api/v1/health` | Состояние сервера, версия, диалект БД (`sqlite`/`postgres`), `authMode` |
| `GET /api/v1/openapi.json` | Спецификация OpenAPI 3.1 |
| `GET /api/v1/search?q=WEB-1` | Глобальный поиск (`Cmd+K`) с учётом RBAC |
| `GET /api/v1/projects/:id/items?cfKey=module&cfValue=Checkout` | Фильтрация кейсов по кастомным полям |
| `GET/POST /api/v1/projects/:id/shared-steps` | Управление переиспользуемыми блоками шагов |
| `GET/POST /api/v1/projects/:id/custom-fields` | Управление кастомными полями проекта |
| `GET/POST /api/v1/items/:id/comments` | Комментарии к тест-кейсам |
| `POST /api/v1/runs/:id/shares` | Создание публичной read-only ссылки на HTML-отчёт (`/r/:token`) |
| `GET /r/:token` | Публичный read-only HTML-отчёт прогона (без авторизации) |
| `GET /api/v1/projects/:id/runs/compare?baseRunId=...&targetRunId=...` | Сравнение двух тест-прогонов (регрессии / исправления) |
| `GET/PUT /api/v1/items/:itemId/api-spec` | Чтение и настройка встроенной HTTP-проверки (API Runner) для тест-кейса |
| `POST /api/v1/runs/:runId/execute-api-checks` | Запуск встроенных API-проверок для прогона по выбранному окружению |
| `GET /api/v1/backup/export` | Полный ZIP-бэкап БД и вложений (только `admin`) |
