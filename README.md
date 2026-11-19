# Trust-it

Go API для публичных карточек товаров, append-only логистической истории и асинхронной аналитики просмотров. Все сервисы разработки запускаются через Docker Compose.

## Запуск

```sh
cp .env.example .env
# При необходимости измените локальные пароли в .env
docker compose up --build -d
```

Контейнеры: API, PostgreSQL, ClickHouse, ClickHouse analytics worker, Swagger UI и Tabix. Миграции PostgreSQL применяются API при старте; таблица ClickHouse создаётся скриптом первичной инициализации и проверяется worker-ом. PostgreSQL и ClickHouse используют отдельные Docker volumes.

### Локальные адреса

| Сервис | Адрес | Назначение |
|---|---|---|
| API | [http://localhost:8080](http://localhost:8080) | Корень перенаправляет в Swagger UI |
| Swagger UI | [http://localhost:8082](http://localhost:8082) | Интерактивная документация всех реализованных endpoints |
| Tabix | [http://localhost:8083](http://localhost:8083) | SQL-интерфейс, автоматически настроенный на ClickHouse |
| ClickHouse HTTP | [http://localhost:8123](http://localhost:8123) | HTTP-интерфейс БД; используется worker-ом и Tabix |
| PostgreSQL | `localhost:5432` | Транзакционная БД API и outbox queue |

Метрики API доступны в формате Prometheus по адресу [http://localhost:8080/metrics](http://localhost:8080/metrics). Endpoint предназначен для локального или доверенного мониторинга; не публикуйте его в незащищённую сеть.

Порты настраиваются через `HTTP_PORT`, `SWAGGER_PORT`, `TABIX_PORT`, `CLICKHOUSE_HTTP_PORT` и `POSTGRES_PORT`. Нативный TCP-порт ClickHouse доступен только внутри Docker-сети. Если меняете `SWAGGER_PORT`, обновите также `SWAGGER_URL`. Если меняете `CLICKHOUSE_HTTP_PORT`, обновите `TABIX_CH_HOST` так, чтобы он содержал адрес ClickHouse, доступный браузеру, например `localhost:8124`.

При копировании `.env.example` Tabix автоматически подключается к ClickHouse по `localhost:8123` с учётными данными `trustit` / `change-me-clickhouse`. При запуске без `.env` ClickHouse использует локальные значения по умолчанию `trustit` / `trustit-dev`. Tabix и ClickHouse HTTP опубликованы только на loopback (`127.0.0.1`); измените пароли перед использованием в общей или production-сети. Порт ClickHouse доступен с хоста, чтобы браузер Tabix мог подключиться к нему напрямую.

## API v1

API возвращает JSON, кроме endpoint QR, который отдаёт PNG. В развёрнутом окружении следует использовать HTTPS. Тела POST ограничены 1 MiB.

### Создать товар

`POST /api/v1/items`

Заголовки: `Content-Type: application/json`, обязательный `Idempotency-Key` (1–200 символов).

```json
{
  "producer_id": "producer-123",
  "sku": "SKU-42",
  "name": "Пример товара",
  "description": "Описание",
  "attributes": {"color": "blue", "weight_g": 250}
}
```

Сервер назначает UUIDv4 и версию 1. Создание товара, версии, outbox-события, delivery для будущего blockchain batcher и запись идемпотентности фиксируются одной транзакцией. Повтор ключа с тем же телом возвращает прежний ответ; с другим телом — `409 Conflict`.

### Получить карточку и записать просмотр

- `GET /api/v1/items/{item_id}` — JSON API.
- `GET /i/{item_id}` — публичный URL из QR.

Успешное чтение добавляет событие просмотра в ограниченный буфер API. Запрос карточки не ждёт PostgreSQL outbox writer или ClickHouse. В событии нет IP-адреса и идентификатора пользователя; записываются ID события, ID товара и UTC-время просмотра. Буфер допускает потерю просмотров при заполнении или перезапуске, согласно требованиям к аналитическим данным.

Ответ содержит объект `item` и массив `history`. Для новой версии товара проверка остаётся `unconfirmed` до будущей блокчейн-интеграции. Ошибки возвращаются как `{ "code": "...", "message": "...", "request_id": "..." }`.

### Получить QR-код

`GET /api/v1/items/{item_id}/qr`

Возвращает PNG 256×256 (`Content-Type: image/png`), который ведёт на `PUBLIC_BASE_URL/i/{item_id}`. Картинка генерируется при запросе и не сохраняется. Для некорректного UUID возвращается `400`, для неизвестного товара — `404`.

### Добавить событие истории

`POST /api/v1/items/{item_id}/history`

Заголовок `Content-Type: application/json`. Передайте `Idempotency-Key` или `event_id` в теле; если заданы оба, ключ запроса берётся из заголовка.

```json
{
  "event_type": "warehouse_departure",
  "occurred_at": "2026-11-19T12:00:00Z",
  "actor_id": "distributor-17",
  "payload": {"warehouse": "msk-1"}
}
```

`event_type` и `occurred_at` обязательны; `payload` по умолчанию `{}`. Событие и `history_event.created` outbox-запись сохраняются одной транзакцией. Событие нельзя обновить или удалить обычными операциями. Повтор с тем же ключом и телом возвращает первоначальный `201`; конфликт ключа или повторно использованный `event_id` с другим запросом возвращает `409`. `actor_id` — заявленное поле, не подтверждённая личность.

`GET /healthz` возвращает `204`, если PostgreSQL доступен, иначе `503`. `GET /` перенаправляет в Swagger UI.

## Outbox и аналитика

PostgreSQL `outbox_events` — transactional outbox. Таблица `outbox_deliveries` работает как сохраняемая в PostgreSQL delivery queue с отдельной записью на consumer, lease для зависших задач, повторными попытками и статусом `dead`. Это позволяет добавлять нескольких независимых consumer без преждевременного подтверждения события другим обработчикам.

События просмотров асинхронно записываются в outbox с delivery `clickhouse`. `analytics-worker` опрашивает очередь, вставляет события в `trustit.views` по HTTP `JSONEachRow` и подтверждает доставку только после успешного ответа ClickHouse. Ошибки получают backoff и повторяются до 10 попыток; после этого delivery помечается `dead` и остаётся в PostgreSQL для диагностики. Повторная доставка может дать дубликат строки; `ReplacingMergeTree` использует `event_id` для дедупликации при слиянии частей. Схема метрик и retention пока не зафиксированы.

Записи `item_version.created` создают delivery `blockchain_batcher`, который будет обрабатываться в отдельном блокчейн-этапе. События истории остаются в outbox для дальнейших consumers.

ClickHouse разрешает CORS для прямого подключения Tabix. Пользователь/пароль ClickHouse передаются в браузер локального Tabix, поэтому используйте эти настройки только в локальной или защищённой сети и задавайте отдельные пароли для среды.

## Резервное копирование PostgreSQL

Команда ниже сохраняет custom-format dump в `backups/` (эта папка исключена из Git):

```sh
scripts/backup-postgres.sh
# или укажите путь к файлу
scripts/backup-postgres.sh /secure-backups/trustit.dump
```

Проверка действительно восстанавливает dump во временную отдельную БД в контейнере PostgreSQL, проверяет ключевые таблицы и удаляет временную БД:

```sh
scripts/verify-postgres-backup.sh backups/trustit-YYYYMMDDTHHMMSSZ.dump
```

Запускайте backup по расписанию средствами хоста и регулярно выполняйте проверку восстановления. Скрипты не настраивают расписание, репликацию или отказоустойчивое хранилище; целевые RPO=0 и RTO до 15 минут требуют отдельной production-конфигурации. Оценки объёма данных и роста приведены в разделе 7 [системного дизайна](sysdiz.md#7-оценка-объёма-хранения); они не включают точный запас на индексы, WAL, реплики и резервные копии.

## Swagger и OpenAPI

Swagger UI доступен на [http://localhost:8082](http://localhost:8082); OpenAPI-спецификация — [openapi.yaml](openapi.yaml). Swagger UI запускается контейнером в Compose.

## Ограничения текущей версии

- Аутентификация и авторизация записывающих API пока не реализованы; `producer_id` и `actor_id` являются заявленными значениями.
- Внешние блокчейн-смартконтракты и EVM ещё не подключены.
- Просмотры могут теряться до фиксации в PostgreSQL outbox; аналитика не влияет на ответ API.
- ClickHouse использует локальные учётные данные по умолчанию; перед использованием в общей или production-сети задайте пароль в `.env`. Tabix доступен только через loopback.
