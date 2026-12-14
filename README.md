# devrage-ru

[![npm version](https://img.shields.io/npm/v/devrage-ru?color=e11d48)](https://www.npmjs.com/package/devrage-ru)
[![Bun](https://img.shields.io/badge/runtime-Bun-f9f1e1?logo=bun&logoColor=000)](https://bun.sh)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Русско-английский CLI-инструмент на **Bun** для подсчёта матов и эмоциональных срывов во всех ваших локальных сессиях AI coding-агентов. Вдохновлён [`gricha/devrage`](https://www.npmjs.com/package/devrage), но с полноценным русским словарём, поддержкой современных баз агентов и кросс-агентной дедупликацией.

- **100% локально** — читает локальные SQLite/JSONL базы в режиме `readonly`, ничего никуда не отправляет.
- **Zero-build на Bun** — запускается напрямую из TypeScript через `bun` с нативным `bun:sqlite` и `Bun.zstdDecompressSync`.
- **3-слойный словарь RU + EN** — 1 525+ готовых русских словоформ + морфологический движок (приставки, чередования, возвратные `-ся`, опечатки) + деобфускация гомоглифов/leetspeak и цензуры звёздочками — с жёсткой защитой от ложных срабатываний.

## Быстрый старт

```bash
bunx devrage-ru
```

С генерацией standalone HTML-отчёта:

```bash
bunx devrage-ru --html devrage-report.html
```

Или глобальная установка / запуск с GitHub:

```bash
bun add -g devrage-ru
# или напрямую из репозитория
bunx github:sabraman/devrage-ru
```

## Поддерживаемые агенты

| Агент | Где ищет историю | Особенности |
| --- | --- | --- |
| **T3 Code** | `~/.t3/userdata/statev2.sqlite`, `state.sqlite` | Читает `orchestration_v2_projection_messages` и v1, фильтрует `createdBy = "user"`, разбивает статистику по провайдерам (`opencode`, `antigravity`, `codex`, `grok`, `cursor`, `claude`, `cline`) |
| **OpenCode** | `~/.local/share/opencode/opencode.db` | Пропускает `synthetic` системные части |
| **Codex** | `~/.codex/sessions/**/*.jsonl`, `~/.codex/archived_sessions/**/*.jsonl` | Быстрая префильтрация строк перед `JSON.parse`, отсекает `<environment_context>`, `AGENTS.md`, делегации |
| **Cursor** | `~/Library/Application Support/Cursor/User/**/state.vscdb` | Читает `ItemTable` и `cursorDiskKV` |
| **Antigravity** | `~/.gemini/antigravity*/brain/*/transcript.jsonl` | Вытаскивает чистый `<user_request>` без системных обёрток |
| **Zed** | `~/Library/Application Support/Zed/threads/threads.db`, `conversations/*.json` | Распаковывает `zstd`-треды через `Bun.zstdDecompressSync` |
| **Cline / Roo Code** | `~/.cline/data/sessions/*/*.messages.json`, VS Code/Cursor `globalStorage` | Поддерживает новый формат Cline CLI и старый `api_conversation_history.json` |
| **Claude Code** | `~/.claude/projects/**/*.jsonl`, `$CLAUDE_CONFIG_DIR` | Стандартные JSONL-транскрипты |
| **Amp** | `~/.local/share/amp/threads/*.json` | JSON-треды |
| **Pi** | `~/.pi/agent/sessions/**/*.jsonl` | JSONL-сессии |
| **Goose** | `~/.local/share/goose/sessions/sessions.db` | SQLite-сессии |

Если вы работаете через оркестратор (например, T3 Code поверх OpenCode/Codex), кросс-агентная дедупликация автоматически снимает дубликаты (отключается флагом `--no-dedupe`).

## Как устроен словарь (RU + EN)

1. **Курируемый лексикон (`src/detector/ru-lexicon.ts`)** — 1 525 нормализованных словоформ из открытых русских словарей (`bars38/Russian_ban_words`, `denexapp/russian-bad-words`, `LDNOOBW`, `censor-text`), очищенных от не-матов и медицинских терминов.
2. **Морфологический движок (`src/detector/ru.ts`)** — правила для всех базовых и производных корней (`хуй`, `блять`, `ебать`, `пиздец`, `еблан`, `долбоёб`, `уёбище`, `сука`, `мудак`, `пидор`, `гандон`, `залупа`, `шлюха`, `манда`, `трахать`, `говно`, `дерьмо`, `жопа`, `срать`/`дристать`/`пердеть`, `ссать`, `дрочить`, `хер`, `ублюдок`, `мразь`, `придурок`, `дебил`, `идиот`, `урод`, `дурак`, `тупой`, `лох`, `хрень`, `фигня`, `хз`, `пипец` и др.):
   - одиночные и двойные приставки (`подзаебаться`, `поуебищному`, `остопиздеть`, `исхуярить`);
   - чередования (`пизд`↔`пизж`: `пизжу`/`спизжу`; `еб`↔`яб`: `подъябывать`; `дроч`↔`драч`↔`дрюч`);
   - возвратные `-ся`, растяжения (`бляяяять`, `пиздееец`), опечатки (`бдять`, `ебпнат`, `долбоаеб`, `fucknig`, `fukcing`), транслит (`blyat`, `pizdec`).
3. **Деобфускация и защита от шума (`src/detector/index.ts`)**:
   - ловит смешанные гомоглифы/leetspeak (`хyй`, `6лять`, `п1здец`, `бл9ть`, `траxать`) и цензуру со звёздочками (`б****`, `х****`, `е*****`, `f***`);
   - игнорирует блоки кода `` ```...``` ``, URL и файловые пути;
   - содержит белый список исключений (`употреблять`, `подебажить`, `просрочка`, `маркдаун`, `команда`, `веб`, `себе`, `очки`, `спам`, `nah` и сотни других), чтобы не плодить ложные срабатывания.

## Опции CLI

```text
bunx devrage-ru [scan] [опции]

  --agent, -a <name>   Только один агент (t3code, opencode, codex, cursor, antigravity, zed, cline, claude, amp, pi, goose)
  --lang, -l <mode>    Словарь: all (по умолчанию), ru, en
  --since, -s <date>   Только сообщения с указанной даты (ISO 8601)
  --day, --days [n]    За последние n дней (по умолчанию 1)
  --week               За последние 7 дней
  --month              За последние 30 дней
  --no-dedupe          Не убирать дубликаты между T3 Code и провайдерами
  --html <file>        Сохранить standalone HTML-отчёт с графиками
  --json               Вывести результат в JSON
  --audit              Показать все уникальные найденные словоформы с контекстом
  --peaks              Показать топ-10 самых эмоциональных сообщений
  --help, -h           Справка
```

### Пример вывода

```text
  devrage RU + EN отчёт · вся локальная история
  ──────────────────────────────────────────────────────────────
  сообщений проверено  1 240 (сырых: 1 410, дубликатов снято: 170)
  всего матов            312 (25.2 на 100 сообщ.)
  сообщений с матом      184 (14.8% от всех)
  RU / EN              RU 248 · EN 64
  жёсткость            жёсткий 261 · средний 32 · мягкий 19
```

## Тесты

```bash
bun test
```

## Благодарности

- Идея и оригинальный CLI: [gricha/devrage](https://www.npmjs.com/package/devrage)
- Открытые базы для курируемого русского лексикона: `bars38/Russian_ban_words`, `denexapp/russian-bad-words`, `LDNOOBW`, `censor-text`

## Лицензия

[MIT](./LICENSE)
