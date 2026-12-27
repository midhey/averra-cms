---
title: Стили
description: "Стили админки на @averra/ui и frontend-kit, токены, компоненты, и тема сайта."
sidebar:
  order: 8
---

Для разработчика админки и блоков. После страницы вы напишете стиль, который пройдёт проверки,
переживёт смену темы и не сломает вид лендинга в предпросмотре.

В Averra две независимые системы стилей: **админка** — на Sass-основе `@averra/ui`, и **сайт** —
блоки на CSS Modules и теме сайта из `@averra/tokens`. Они не смешиваются.

## Админка: `@averra/ui` и frontend-kit

`packages/ui` — foundation из [frontend-kit](https://github.com/midhey/frontend-kit) владельца
(чистый Sass, без React) и тема Averra. Входы — только через `exports` пакета:

| Вход | Что | CSS |
|---|---|---|
| `@use "@averra/ui" as ui;` | Sass API: `ui.rem()`, `ui.em()`, `ui.fluid()`, `ui.focus-ring`, `ui.reduced-motion`, `ui.breakpoint(small \| tablet \| medium \| wide)`, `ui.breakpoint-down(…)`, `ui.sticky-aside(…)` | нет |
| `@averra/ui/preset` | токены, сброс, базовые правила, утилиты (`.visually-hidden`, `.skip-link`, `.container`) | да |
| `@averra/ui/themes/averra` | тема Averra: тёплый светлый фон, синий акцент, Golos Text и JetBrains Mono | да |

Глубоких импортов нет. Откуда взят foundation, что в нём изменено и как синхронизироваться с
китом — [README пакета](https://github.com/midhey/averra-cms/blob/master/packages/ui/README.md).

### Токены

Слои: **primitives** (палитра, шкалы) → **semantic** (роли: фон, поверхность, текст, граница,
действие, фокус, статусы) → component (только при реальной нужде).

- Стили берут **семантические роли**: `var(--color-text)`, `var(--color-surface)`,
  `var(--radius-control)`, `var(--shadow-raised)`. Шкалу отступов `--space-1…8` брать можно.
- **Нельзя:** сырые цвета (HEX, `rgb()`, `oklch()`, именованные вроде `white`), палитру
  `--palette-*` и примитивы радиусов, теней и текста (`--radius-small`, `--shadow-small`,
  `--type-3`) вне `packages/ui/src/foundation/tokens/` и `packages/ui/src/themes/`. Тема меняет
  роли — такой цвет она не переключит.
- **Системные цвета** (`Highlight`, `CanvasText`, `Canvas`…) — только внутри
  `@media (forced-colors: active)`.
- **Новая роль** — по смыслу, а не по виду (`--color-surface-sidebar`, а не `--color-beige`): в
  `tokens/_semantic.scss` со значением на палитре кита и в теме Averra. Переменная внутри
  компонента (`--status-text` у `StatusPill`) берёт значение только из роли.

### Органы управления: рамка, наведение, выключенное

Кнопки, флажки, переключатели и карточки-переключатели (`SegmentedControl`, виды cards и list) берут свои роли, а не `--color-border`; `--color-border` остаётся у разделителей и рамок поверхностей:

| Роль | Что |
|---|---|
| `--color-control-border` | рамка в покое, не меньше 3:1 к фону и поверхностям (WCAG 1.4.11) |
| `--color-control-border-hover`, `--color-control-hover` | наведение: рамка темнеет до 3:1 и выше, заливка чуть темнеет. Заметность держится в первую очередь на рамке (заливка к поверхности ≈1,2:1), её и проверяет тест |
| `--color-control-active` | нажатие |
| `--color-disabled-text/-surface/-border` | выключенное |

Выключенные контролы используют читаемый приглушённый текст, плоскую заливку и сплошную
рамку. У ghost и danger остаются прозрачная подложка и приглушённый текст. Кнопки обозначают
недоступность через `disabled` или `aria-disabled`, курсор и подсказку. Для `select` сохраняется
`opacity: 1`, чтобы приглушение браузера не снижало контраст. Выключенные варианты
`SegmentedControl` сохраняют свой вид при наведении.
Кнопка «в работе» (`loading`, `aria-busy`) выключенной не считается. Состояния всех видов кнопок —
на `/dev/ui`, раздел «Ряд состояний кнопок» (наведение и фокус там форсирует `data-demo-state`,
только для витрины).

### Таблицы и вкладки на телефоне

`DataTable` с пятью-шестью колонками (приглашения) берёт `compact`: поля ячеек 12px вместо 20px, чтобы таблица помещалась в рамку на 1440 без прокрутки.

Дерево в таблице («Страницы») — проп `tree`: `depth(row)` даёт отступ (28 px на уровень, у карточки
на телефоне 20), `toggle(row)` — кнопку сворачивания с `aria-expanded`. Какие строки видны, решает
экран: таблица получает уже видимые. Место значения в карточке на телефоне — `card` у колонки:
`line` (своей строкой без подписи), `plain` (без подписи в общей строке), `hidden`.

Строки, которые переставляют («Записи», поля типа), — проп `order`: столбец ручек слева, пробел и стрелки
с клавиатуры, объявления диктору. `fixed(row)` — неподвижная строка без ручки. Пока порядок менять
нельзя (идёт поиск), экран передаёт `paused`.

`DataTable`: у колонки действий ставим `pinned` — она прижата к правой границе рамки и не уезжает
при прокрутке вбок; у остальных колонок со строковым заголовком значение подписывается в карточке
(`label` — если заголовок не строка). Уже 40rem строка — карточка, в ней текст переносится по
любым символам (длинная почта), горизонтальной прокрутки нет. Роли `table`, `rowgroup`, `row`,
`columnheader`, `rowheader` и `cell` у `DataTable` записаны явно: на телефоне у `table`, `tbody`,
`tr` и `td` меняется `display`, и Safari с VoiceOver без ролей теряет семантику таблицы
(заголовки колонок и связь ячеек с ними). Полосы вкладок показывают тенью у
края, что за ним есть ещё: `TabList` проверяет прокрутку и размеры через `ResizeObserver` и
включает только нужный край атрибутами `data-more-start` и `data-more-end`. Когда вкладки
помещаются, градиентов нет. Цвет подложки задаёт `--tabs-backdrop` у родителя (в сводке заявок —
поверхность карточки, в редакторе — боковая поверхность, по умолчанию — фон страницы).
Пустые группы сводки заявок — приглушённые строки без рамок; на `/dev/ui` их показывает период
«7 дней». У таблицы тень у прижатой колонки включает `DataTable`
атрибутом `data-more`, пока справа спрятаны колонки (`box-shadow` у ячейки при `border-collapse`
не виден, поэтому тень — псевдоэлемент). Точка «требует внимания» — ромб: янтарь с контрастом 3:1
по светлоте сливается с зелёным, тон отличает форма.

### Как писать стиль

- Только `.module.scss` рядом с компонентом, первой строкой `@use "@averra/ui" as ui;`. Ни одного
  `.css` в админке.
- Размеры — `ui.rem()`; медиазапросы — `ui.breakpoint()` (от ширины) и `ui.breakpoint-down()`
  (уже неё), без сырых `@media` по ширине. Шкала одна на админку, кит, справочник и блоки сайта:
  `small` 40rem, `tablet` 48rem, `medium` 64rem, `wide` 75rem (`foundation/config`); блоки сайта —
  чистый CSS без Sass, их `@media` пишут те же числа. Сырую ширину stylelint ловит в админке и в
  `packages/ui/src` (кроме `foundation` и тем, где шкала объявлена); кольцо фокуса — `ui.focus-ring`; анимации — с
  `ui.reduced-motion`. Сырой `px` stylelint пропускает только у толщины линий: `border*`,
  `box-shadow`, `outline*`, `text-decoration-thickness`.
- Боковая панель рядом с длинным содержимым (карточка ученика или заявки, справка курса, состав и
  поля урока, предпросмотр баннера cookie) — `@include ui.sticky-aside($from)`: с ширины `$from`
  она прижата к верху окна при прокрутке, а если выше окна — прокручивается сама. `$from` —
  ширина, с которой панель точно стоит рядом с содержимым (`medium`, `80rem`, `90rem`), или `null`,
  когда колонки включает `@container`.
- Раскладка части экрана, которая живёт и в широкой колонке, и в узкой, — по ширине своего
  контейнера: `container-type: inline-size` и `@container (min-width: …)`, как у списка сведений
  (`Facts`). Без поддержки container queries должна остаться рабочая узкая раскладка.
- Классы CSS-модулей — `camelCase`; в пакете `ui` — kebab-case и BEM.
- Переменные темы сайта (`--color-accent`, `--radius`…) — только там, где стоит сама
  тема сайта: кабинет ученика и предпросмотр урока. В кабинете стили берут роли кита, а не эти
  переменные (раздел «Кабинет ученика и справочник» ниже). Имена, которых нет среди ролей админки,
  перечислены в `apps/admin/src/theme/_site-theme.scss`, модуль подключает их
  `@include site-theme.declare` под `:where()`: так `styles.test.ts` видит, откуда берётся
  `var()`, а `site-theme.test.ts` проверяет, что каждое имя пишет `themeToCss`.
- **Глобальный слой** (preset, тема, шрифты) — только в `apps/admin/src/styles/global.scss`. Он
  ставится отдельным `<style data-admin-global>` и **не попадает в предпросмотр**: сброс и токены
  админки не меняют вид лендинга в iframe. Поэтому `:global` в модулях без нужды не пишем — он
  уйдёт в предпросмотр.
- **Шрифты** — свои, из `@fontsource/*`, свои `@font-face` в `styles/_fonts.scss`: только WOFF2,
  кириллица и латиница. Google Fonts и внешних CSS нет.

### Компоненты

`apps/admin/src/ui`: `Button`, `IconButton`, `Icon`, `TextLink`, `Breadcrumbs`, `Disclosure`,
`FilterChips`, детали «тетради» кабинета (`PaperSheet`, `Tape`, `Sticker`, `Stamp`, `HandNote`,
`FolderCard`, `CardStack`, `LevelTag`, `LevelRoad`, `SegmentedProgress`, `BurgerMenu`, `LogoText` —
ниже, в «Кабинет ученика»), `Field` (`TextInput`, `TextArea`, `Select`), `LongTextField`,
`Checkbox`, `Switch`, `SegmentedControl`, `Tabs` (и `NavTabs` — вкладки-ссылки подразделов),
`Steps` (`layout`: `list`, `inline` — путь в строку), `Avatar` (`size`: `small`, `large`),
`StatusPill`, `Card`, `DataTable`, `EmptyState`, `InlineAlert`, `QueryState`, `ProgressBar`,
`Dialog`, `AppShell` (знак Averra — SVG из `public/favicon.svg`), `PageHeader`, `Screen`,
`Section`, `SortableList`, `RemovableChip`, составные части списков и экранов (`ItemActions`, `AddItemButton`,
`CopyButton`, `Pagination`, `ExternalLink`, `Note` — таблица ниже). Оболочка экранов —
`src/shell`.

- Настоящие `button`/`a`/`input` с `label`; кнопка по умолчанию `type="button"`; кнопка-иконка —
  только `IconButton` с обязательной подписью; иконки — только `Icon`.
- Видимое кольцо фокуса не отключаем. Выбранное и ошибочное видно не только цветом (подпись жирнее,
  галочка, текст ошибки) — и в режиме принудительных цветов. Правило для этого режима кладём внутрь
  того же блока, вложенным `@media (forced-colors: active)`: так оно не слабее по специфичности и
  стоит ниже. Заливка `Highlight` с `forced-color-adjust: none` — только там, где внутри один текст
  (сегмент). Где внутри рисунок (карточка с миниатюрой) — рамка и знак цветом `Highlight`, фон и
  текст отдаём браузеру. Проверка — e2e «принудительные цвета» в `e2e/tests/dev-ui.spec.ts`.
- Поле передаёт `aria-describedby` экрана дальше: `Field` склеивает его с подсказкой, счётчиком и
  ошибкой.
- Новое состояние компонента показываем на **витрине `/dev/ui`** — она есть только в разработке
  (`pnpm dev`, e2e); в сборке её нет, это проверяет тест.

### Ширина экранов и длинный текст

Ширину задаёт проп `layout` компонента `Screen`.

- `layout="column"` — одна колонка до 880 px вместе с отступами, от левого края рабочей области.
  Подходит для настроек, коротких форм и сведений. Карточки заполняют колонку, поля заполняют
  карточки.
- `layout="wide"` — вся рабочая область. Подходит для таблиц, списков с деталями, статистики,
  дерева курса и редакторов. В списке с деталями задавайте минимум каждой панели и делите
  оставшееся место между ними. На телефоне открывайте отдельную карточку или раскрывайте
  её под списком.

На экранах `column` с `PageHeader` при ширине окна от 1200 px рядом с заголовком видна
кнопка **«Во всю ширину»**. Она разворачивает все экраны-колонки до ширины рабочей области.
Выбор хранится в `localStorage` этого браузера. Когда хранилище недоступно, выбор действует
до перезагрузки, после которой снова используется колонка. Оба состояния кнопки есть на `/dev/ui`.

`LongTextField` подходит для текстов на несколько абзацев. Поле растёт с переносами строк
до предельной высоты, дальше прокручивается. **Развернуть** открывает то же значение в рабочей
области. **Готово** или Esc возвращает фокус на кнопку, правки остаются в форме. Подпись,
подсказка, ошибка и счётчик берутся из `Field`. Для полей с `parseTextBody` задайте
`format="text-body"` или метаданные `x-text-body` в Zod-схеме. Действия добавляют `## ` или
`- ` к текущей строке или выделенным строкам.

### Флажки и переключатели

`Switch` — включение одной настройки, `Checkbox` — согласие, подтверждение или выбор пунктов
из набора. Оба используют нативный `input type="checkbox"`, у `Switch` роль `switch`; подпись
нажимается целиком, Space меняет состояние, `hint` и `error` связаны через `aria-describedby`.
`Checkbox` поддерживает `indeterminate` для частичного выбора.

Стиль всей админки выбирается в `apps/admin/src/ui/control-style.ts`: `SWITCH_STYLE`
(`minimal`, `icon`, `ios`, по умолчанию `icon`) и `CHECKBOX_STYLE` (`classic`, `soft`, по умолчанию
`classic`). Проп `variant` нужен витрине. На `/dev/controls` все варианты и состояния показаны
одновременно в светлой и тёмной теме; ссылка есть на `/dev/ui`. Обе витрины доступны без входа
только в разработке и исключены из рабочей сборки. У iOS-варианта включённая дорожка цвета действия,
белый ползунок с тенью; при уменьшении движения анимации отключаются у всех вариантов.

### Проверки в `pnpm check`

- stylelint по `*.scss` и CSS блоков `packages/blocks/**/*.css` (конфиг кита,
  `stylelint.config.mjs`). Сверх набора кита:
  - цвет — только ролью: HEX, именованные цвета и функции `rgb()`/`hsl()`/`oklch()`/`color()` —
    только в `packages/ui/src/foundation/tokens` и `packages/ui/src/themes`; `color-mix()` с ролями
    можно;
  - `var(--palette-*)` и примитивы `--radius-small|medium|round`, `--shadow-small|surface`,
    `--type-N` — тоже только там;
  - в админке — сырой `px` только у толщины линий и медиазапросы по ширине только миксинами;
  - в `.module.scss` админки (кроме самих мастеров в `apps/admin/src/ui`) в селекторе нет тегов
    `a`, `button`, `input`, `select`, `textarea` (`selector-disallowed-list`): правило по тегу
    перебивает мастер. Вид — пропсом мастера, место в сетке — классом на обёртке или на элементе;
    если тег всё же нужен (`justify-self` кнопки в сетке, база голого поля под `:where`, кольцо
    фокуса), — строка исключения с причиной над правилом;
  - законное исключение (запасной цвет, префикс для старого Safari) — строкой
    `stylelint-disable-next-line <правило> -- причина`;
- граница токенов — `packages/ui/src/check-tokens.test.ts`, по всем стилям без исключений;
- каждый `.scss` компилируется, каждая `var(--…)` объявлена, каждый `.module.scss` админки
  начинается с `@use "@averra/ui" as ui;` — `styles.test.ts`;
- контраст темы — `theme.test.ts`: текст 4,5:1 (в том числе выключенный), граница полей, кнопок и
  кольцо фокуса 3:1, наведение заметно. Поменяли цвет — тест скажет, если стало нечитаемо.

### Оформления и режимы админки

`packages/ui/src/themes/_averra.scss` задаёт базовые светлые роли на `:root`, тёмные — на
`:root[data-theme="dark"]`. Режим `data-theme="system"` следует за `prefers-color-scheme`.
`packages/ui/src/themes/_site.scss` добавляет роли оформления «В цветах сайта» при
`data-theme-appearance="site"` и загруженной палитре. Компоненты используют семантические токены.
Области `data-theme-scope` переиспользуют те же роли. Витрина `/dev/ui` показывает оба оформления
в светлом и тёмном режимах рядом.

`adminSiteVariables` из `@averra/tokens/admin-theme` проверяет опубликованную тему по схеме и
переводит акцент, фокус, рамки полей, светлые фон и боковую панель, скругления в переменные ролей.
Для тёмного режима используются тёмные поверхности Averra и светлая производная акцента, если
нужно поднять контраст. Типографику, плотность, цвета статусов и многие поверхности задаёт Averra.
Роли получают только цветовые значения `#RRGGBB` и радиус из шкалы темы.

В [профиле](/averra-cms/admin/profile/) `AdminThemeControl` хранит режим под прежним ключом
`averra-admin-theme`, оформление — под `averra-admin-appearance`. Хранилище браузера привязано к
домену админки установки. Ранний скрипт `apps/admin/public/theme-init.js` восстанавливает выбор и
проверенный набор переменных из `averra-admin-site-palette-v1` перед загрузкой React. До первого
ответа API без кеша действуют цвета Averra в выбранном режиме. После публикации темы палитра
приходит из существующего кеша запроса сайта, который перечитывается экраном «Тема».

Глобальный слой админки по-прежнему не копируется в iframe предпросмотров. У iframe страниц
(включая изолированный режим со скриптами) и писем явно задано `color-scheme: light`, поэтому
системные элементы сайта и письма не наследуют тёмную схему админки. Цвета самого сайта не меняются.
Подложка рамок использует `--color-preview-surface`: эта роль остаётся светлой в обеих темах,
чтобы прозрачные участки документа не показывали фон тёмной админки.
Рамки выбора блока берут `--color-preview-selection` и `--color-preview-hover`: светлый акцент
тёмной админки потерялся бы на светлой странице, поэтому у предпросмотра свои роли с контрастом 3:1.

`theme.test.ts` проверяет полноту ролей Averra, а `admin-theme.test.ts` — перевод разных палитр
в роли. Контраст текста и кнопок — от 4,5:1, рамок полей и фокуса — от 3:1. E2e профиля проверяет
смену системного режима, обновление после публикации и восстановление палитры до ответа API.

## Кабинет ученика и справочник

Кабинет (`apps/admin/src/learn-app`) и серверный справочник (`apps/api/src/modules/learn/reference-*.ts`)
живут на той же шкале и тех же ролях кита, что админка. Отдельной шкалы `packages/tokens`
(`--space-6` = 1,5 rem, `--text-*`) у них нет.

- **Слои.** `@use "@averra/ui/learn"` (`learn-global.scss` кабинета) — токены кита, глобальные правила
  (полоса прокрутки, фокус, `prefers-reduced-motion`), утилиты доступности, тема кабинета и базовый вид
  ссылок. Сброса и `.container` нет. Корень `learn.html` помечен `data-learn-theme`.
- **Тема сайта → роли.** `learnThemeCss` (`@averra/tokens/learn-theme`) кладёт переменные темы сайта на
  `:root` кабинета или на блок предпросмотра. `@averra/ui/themes/learn` на том же элементе
  (`[data-learn-theme]`) переводит их в роли: `--color-muted` → `--color-text-muted`, акцент →
  `--color-primary`, читаемые «чернила акцента» → `--color-action`, `--radius` → `--radius-*`,
  `--font-body` → `--font-sans`, рукописный — `--font-hand`. Предпросмотр в админке ставит
  `data-learn-theme` на свой блок.
- **Блоки сайта внутри кабинета** (плеер урока, упражнения, `ListenButton` из `@averra/blocks`)
  получают мастер-компоненты кабинета через контекст `LearnPlayerUi` (набор `lessonNotebook` из
  `apps/admin/src/learn-app/LessonNotebook.tsx`) и живут на шкале кита. Слоты: `Button`, `Hint`,
  `Material`, `Row`, `Toc`, `Choice` (вариант ответа — `ChoiceOption`), `Field` (поле ответа —
  `TextInput`/`TextArea`), `Select`, `Progress` (`ProgressBar`). Тест уровня берёт варианты через
  тот же слот (`appearance="card"`), а не переоформляет их снаружи. Правила полей и кнопок сайта в
  `player.module.css` мастер-элементы (`data-learn-control`) не трогают. Без контекста — на сайте и в
  предпросмотре урока — плеер рисует свои кнопки на шкале сайта: предпросмотр ставит
  `data-site-scale` на свой блок, на нём `learnThemeCss` объявляет `themeScales`.
- **Справочник** получает тот же CSS строкой: `packages/ui/src/learn-server.scss` собирается в
  `apps/api/src/modules/learn/reference-kit-css.ts` командой
  `pnpm --filter @averra/ui build:learn-css`. Раскладка его страниц (шапка, картотека, статья,
  подвал) — `packages/ui/src/_learn-reference.scss`, она подключается последней и уточняет
  мастер-компоненты. Руками собранный файл не правят — тест `@averra/ui` сверяет строку с
  исходником. CSS строкой прямо в `.ts` не пишем: его не видят ни stylelint, ни проверка токенов.
- **Порядок CSS кабинета.** Порядок, в котором Vite склеивает CSS модулей, — это порядок импортов,
  а его переставляет сортировка Biome. Поэтому общий вид элементов в оболочке (`learn.module.scss`:
  отступы и размеры заголовков, вид голого `input`) написан под `:where(.shell)` с нулевым весом:
  любой класс компонента (`.eyebrow`, `TextInput`) сильнее при любом порядке. Своё правило «для
  всех элементов кабинета» пишите так же; правило, которое должно выиграть у глобального слоя кита
  (`:focus-visible`), — с весом элемента, а не класса (пример — фокус поля в оболочке).

### Мастер-компоненты

Один элемент — один компонент: страница не верстает свою кнопку, крошки или раскрывашку. Не хватает
варианта — проп в компоненте и строка на витрине `/dev/ui` (группа «Кабинет», три темы сайта).
Стили — миксины `@averra/ui/components`: их берут и CSS-модули React, и CSS справочника, разметка
одна.

Размер выбирают пропсом (`size`, `shape`, `padding`), в том числе на телефоне: если макет телефона
просит другой размер, страница выбирает его через `useMediaQuery(PHONE_SCREEN)`, а не правилом
поверх мастера. stylelint запрещает теги мастеров в селекторах модулей админки (см. «Проверки»),
а тест `packages/ui/src/components.test.ts` дополнительно обходит все `.module.scss` кабинета и
падает, если правило на `> a`, `> button` или `button` задаёт высоту, поля, кегль или вес.

Сообщения и ошибки кабинета — `InlineAlert` (с `action`: «Повторить загрузку», «Объединить
прогресс»), экран «не найдено» — `EmptyState` с `headingLevel={1}`, ошибка флажка — проп `error`
у `Checkbox` (`announceError`, если она появляется после отправки). Своих классов плашек и
красного текста у страниц нет; `role="alert"` — только у ошибки.

| Компонент | Пропсы | Разметка (контракт миксина, общий с серверным HTML) |
|---|---|---|
| `Button`, `buttonClassName` | `variant`: `primary`, `secondary` (обводка), `quiet`, `inverse` (светлая на тёмной подложке), `outline` (прозрачная рядом с `inverse`), `highlight`, `brand` (вторичная с рамкой цвета темы), `danger`; `size`: `compact` (28 px, на сенсорном экране 44 — строка списка слов), `small` (36 px), `medium` (44 px), `large` (52 px), `xl` (54 px, 17 px, первый экран кабинета); `block` (во всю ширину), `wrap` (подпись переносится, кнопка не шире колонки), `align`: `center`, `start` (пункты меню), `loading`, `icon`. Нажатие при `loading` и `aria-disabled` гасит сам (и отправку формы). Высоту, поля, кегль и вес страница снаружи не меняет — только место в сетке. Миксины `button-base`, `button-size`, `button-block`, `button-disabled` | `a.ref-button[data-variant][data-size=small\|large][data-block][aria-disabled]` |
| `IconButton`, `iconButtonClassName` | `label` (обязателен), `icon`, `variant`: `quiet`, `secondary`, `primary` («Слушать» в тесте уровня), `danger` (удаление в строке списка); `size` (как у `Button`, `compact` — озвучка в «Словах урока»), `shape`: `square`, `round` (круг), `badge`, `loading` (спиннер вместо иконки); нажатие при `aria-disabled` гасит сам. Радиус и ширину кнопки страница не задаёт | — |
| `TextLink`, `textLinkClassName` | `variant`: `plain` (цвет текста, тонкая линия), `action` (жирная, линия `--color-link-line`); `size`: без него — кегль текста вокруг, `body`, `caption` («Справочник курса», «Все курсы →» на телефоне). Ссылка на страницу — `TextLink`, своих классов ссылки-действия у страниц нет | `class="text-link"` |
| `TextLinkButton` | действие без перехода в виде ссылки («Изменить почту», «Пройти урок ещё раз»): `variant` и `size` как у `TextLink`, `danger`, `loading`; при `aria-disabled` выглядит недоступной (без линии) и нажатие не срабатывает | — |
| `InlineAlert` | `tone`: `info`, `success`, `warning`, `danger` (`role="alert"`); `title`, `action`; `icon={false}` — без значка и плотнее (пояснение в окне с формой); `live` — появилось после действия или выбора (`role="status"`); `static` — постоянная ошибка без `role="alert"`; `focusable` и `ref` — фокус на итог («Пароль изменён») | — |
| `QueryState` | `query` (результат `useQuery`), `loading` (подпись скелетона), `skeleton`, `errorTitle`, `isEmpty`, `empty`, `children(data)`: загрузка — скелетон с `role="status"`, ошибка — `InlineAlert` с «Повторить», пусто — `empty` | — |
| `Switch` | `label`, `hint`, `error`, `variant`; `busy` — идёт запрос после переключения: в фокусе, второе нажатие не срабатывает | — |
| `ProgressBar` | `value`, `max`, `tone`: `primary`, `action`, `level`, `inverse`, `success` («Что заполнить»); `size`: `medium`, `thin`; подпись — `aria-label` (или `aria-hidden`, когда число сказано текстом). Миксин `progress` — и у полосы чтения справочника | `progress` |
| `ItemActions` | действия пункта списка: `noun` («поле», «пункт», «блок») и `name` — в подписях кнопок; `index`, `count`, `onMove`; `onRemove` (вернул `false` — передумали); `removeUnavailable` (причина, корзина `aria-disabled`); `scope`, `focus` (`item`, `neighbour`, `fallback`) — куда фокус после удаления; `layout`: `row`, `column` (на телефоне строкой); `leading` (ручка). Стрелок у единственного пункта нет | — |
| `AddItemButton` | «Добавить …» под списком: `children`, `onAdd`, `limit` (почему больше нельзя: кнопка `aria-disabled`, пояснение под ней связано `aria-describedby`), `size`, `block`, `ref` | — |
| `CopyButton`, `useCopy` | `text`, `copied` (итог), `source` (поле, `pre`, `code`: при отказе браузера текст выделяется) и пропсы `Button`; строка состояния `role="status"` есть всегда. `useCopy` — то же без кнопки (окно токена) | — |
| `Pagination` | `offset`, `pageSize`, `total`, `busy` (грузится страница — листать нельзя), `onChange(offset)`, `label`; одна страница — навигации нет | `nav > button + span + button` |
| `ExternalLink` | ссылка в новую вкладку: `rel="noopener noreferrer"`, значок «наружу», скрытое «(откроется в новой вкладке)»; `variant`: `plain`, `action`, `inherit`; `button` (`variant`, `size` — вид кнопки); `icon`; `note` — своя скрытая подпись. Свой `<a target="_blank">` не пишем | — |
| `Note`, `noteClassName` | пояснение-подпись: приглушённый текст без отступов; `size`: `caption`, `small`; `inline` — `span`. Свой `.note`/`.hint` в модуле не заводим, отступ — от раскладки | — |
| `ChoiceOption` | вариант ответа (радио-карточка): `appearance`: `pill` (урок), `card` (тест уровня: 58 px, буква в кружке, радио скрыто, в контрастном режиме видно); `result`: `correct`, `incorrect` (пунктир и зачёркнутый текст). Миксин `choice-option` — и у «Проверьте себя» справочника | `label[data-appearance][data-result] > input[type=radio] + span[data-part=option-key]? + span[data-part=option-text] + span[data-part=option-result]?` (справочник: `.question-options label`) |
| `Field` (`TextInput`, `TextArea`, `Select`, `FloatingInput`) | `TextInput`: `size`: `medium`, `large` (50 px, поиск каталога), `title` (кегль и вес заголовка), `mono`, `icon`, `prefix` (длинный обрезается слева, полю остаётся половина); `FloatingInput`: `code` (код из письма). Вид поля — миксин `field`: тот же у поиска и выбора курса справочника и у полей ответа плеера в кабинете | `input`, `textarea`, `select`, `span[data-part=trigger]` (справочник: `.catalog-controls`) |
| `Breadcrumbs` | `items: { label, link? }[]` (ссылка — render-функция с `title` и `children`), `label`, `current` | `nav.crumbs > ol > li > a/span[aria-current]` |
| `Disclosure` | `summary`, `variant`: `quiet`, `card`, `add` (карточка пунктиром, «+ своё слово»), `action` (подчёркнутая ссылка, «Изменить цель»), `divider` (раздел под чертой, «Мои данные…»), `toc`; `open`, `onToggle`. В админке и кабинете сырой `<details>` не пишут | `details.disclosure[data-variant] > summary + div` |
| `FilterChips` | `label`, `options: { value, label, count? }[]`, `value`, `onChange`. Вид пилюли — общий миксин `chip-pill` с `SegmentedControl appearance="chips"`: компоненты два (кнопки с `aria-pressed` и радиокнопки), пилюля одна | — |
| `Card`, `cardClassName` | `padding`: `normal`, `compact`, `roomy` (18 × 20, на телефоне 16 — колонка помощи кабинета), `none`; `tone`: `default`, `inverse`; `interactive`, `as`. Карточка-стикер — мастер `Sticker` (`tilt="none"`, `font="body"`), а не `Card` с фоном стикера | — |
| `Tabs`, `TabList` | `label`, `items: { id, label, detail?, count? }[]`, `value`, `onChange`, `wrap`; `appearance`: `line` (черта под выбранной), `cards` (карточки в две строки — название и `detail`, выбранная залита главным цветом: модули курса в кабинете). Вид вкладок страница селекторами по `[role="tab"]` не меняет | — |
| `StatusPill` | `tone`: `success`, `warning`, `danger`, `info`, `neutral`, `accent`, `level-1`…`level-6` (цвет уровня темы); `appearance`: `pill`, `dot`, `label`, `chip`, `tag`; `size`: `medium`, `large` (плашки первого экрана: 14 px, на телефоне 13). Бейджи кабинета — только он, цвет не зависит от порядка пунктов | — |
| `Select` (`SelectMenu`) | пропсы `<select>`; на компьютере (точный указатель, от 40rem) — свой список, на телефоне — нативный | `div[data-enhanced] > select + span[data-part=trigger] + div[role=listbox][data-part=list] > div[role=option]` (справочник: `span.select-menu[data-select]`) |
| `PaperSheet` | `rule`: `lined`, `grid`, `plain`; `margin`, `numbered` (номера пунктов `<ol>` на поле), `title`, `titleAside`, `tilt`, `as` | `div[data-rule][data-margin][data-numbered] > header? + div` |
| `Tape` | `position`: `top`, `top-left`, `top-right`, `corner-left`, `corner-right` | `span[aria-hidden][data-position]` внутри листа или стикера |
| `Sticker` | `tone`: 1…5, `font`: `hand`, `body`; `torn` (зубчатый низ), `tilt`, `as` | `div[data-tone][data-font][data-torn]` |
| `Stamp` | `children`, `tone`: `success`, `accent`, `ink`; `size`: `small`, `medium`, `large`; `tilt`, `label` (текст для диктора) | `span[data-tone][data-size]` |
| `HandNote` | `children`, `arrow`: `right`, `down`, `up-right`; `tone`: `ink`, `muted`, `text`; `size`, `tilt`, `as` | `p[data-tone][data-size][data-arrow] > svg[data-part=arrow]` |
| `FolderCard` | `label`, `value`, `note`, `action`, `link` или `href`, `tone`, `tilt` | `article[data-tone] > p[data-part=label\|value\|note] + a` |
| `CardStack` | `depth`: 1, 2; содержимое — в верхней карточке | `div[data-depth] > span[data-sheet]… + div[data-part=card]` |
| `LevelTag` | `level`: 1…6, `children` (код уровня), `shape`: `tag`, `tab`; `title` | `span[data-level][data-shape]` |
| `LevelRoad` | `label`, `items: { code, title?, description?, meta?, link?, level? }[]`, `current`, `variant`: `cards`, `scale`; `hereNote` | `ol[data-variant] > li[data-level][data-state]` |
| `SegmentedProgress` | `label`, `segments: string[]`, `current`, `showLabels` | `ol[data-labels] > li[data-state] > span[data-part=label]` |
| `BurgerMenu` | `logo`, `items: { label, link? или href?, current? }[]`, `actions`, `label`, `toggleLabel`, `hereNote`, `defaultOpen` | `div > a + details > summary + nav > a… + div[data-part=actions]` |
| Шапка и подвал кабинета (`LearnHeader`, `LearnBrand`, подвал `LearnLayout`) и справочника (`reference-layout.ts`) | логотип: `small` (меню телефона и подвал), `inverse`; липкая шапка — настройка сайта. Миксины `learn-header`, `learn-brand`, `learn-nav`, `learn-footer`: одна разметка, вид не копируется; высота логотипа-картинки — токен `--learn-logo-height`. Тест `components.test.ts` сверяет объявления кабинета и справочника | `header[data-sticky] > div[data-part=bar] > a.brand[data-size] (img[data-image-only] \| span[data-part=name]) + nav > a[aria-current]`; `footer > div[data-part=main] > (div > a.brand + address) + ul[data-part=contacts]`, `div[data-part=legal] > span + a[data-part=site] + a` |
| `LogoText` | `text`, `highlight`, `size`: `small`, `medium`, `large`; `tone`: `default`, `inverse`; `pencil`, `link` или `href` | `a[data-size][data-tone] > em + svg[data-part=flourish]` |

У всех кнопок рамка (у залитой — цвета заливки) и одна высота строки: главная и вторичная рядом
одного размера. Крошки — одна строка, длинное многоточием, полный текст в `title`, на телефоне
«… › Раздел › Тема». Раскрывашка открывается плавно (`::details-content`, `interpolate-size`),
без JS. Фильтры на телефоне — лента без видимой полосы прокрутки. Ссылки нигде не берут браузерный
синий: в кабинете `:where(a)` — цвет текста темы и тонкая линия, под курсором — акцент.

Детали «тетради» (`@averra/ui/components`: `_paper.scss`, `_levels.scss`, `_burger-menu.scss`,
`_logo-text.scss`) — те же правила:

- **Наклон** `tilt`: `none`, `left`, `right` — на телефоне вдвое спокойнее. **Подъём** папок и
  карточек дороги уровней — под курсором и при фокусе внутри, при `prefers-reduced-motion` только
  тень. Карточка-ссылка — одна растянутая ссылка, кольцо фокуса у всей карточки.
- **Состояние не только цветом.** У дороги уровней и полосы шагов — текст для диктора
  («пройден», «текущий»), `aria-current="step"`, обводка текущего и пометка «вы здесь»; у пройденных
  частей теста — галочка. Украшения (скотч, листы под стопкой, росчерки) скрыты от диктора.
- **Бургер** — шапка телефона одной строкой: логотип и «Меню ☰». Меню — `<details>`: открывается без
  JS, полоски становятся крестиком, список ложится под строкой шапки; выбор пункта и Esc закрывают
  его (скрипт только помогает). «Войти» — вторичная кнопка внутри меню, под ней главная. Разметка и
  миксин `burger-menu` переносимы в шапку сайта.
- **Логотип текстом** — шрифт заголовков темы (`--font-title`), выделенная часть курсивом чернилами
  пометок, SVG-росчерк под словом; цвета переопределяются на месте (`--logo-accent`,
  `--logo-flourish`). Текст остаётся текстом, ссылка получает имя целиком.

### Токены «тетради»

`packages/ui/src/foundation/tokens/_notebook.scss` берёт цвета четырёх стикеров и шести уровней
из `Theme.palette` через переменные `--theme-sticker-*` и `--theme-level-*`; скотч — полупрозрачный
первый стикер.
`learnThemeCss` подставляет цвета макета для светлой темы без палитры и выбирает цвет текста
между `colors.text` и `colors.surface` по контрасту с уровнем или самым светлым стикером.

| Токен | Что |
|---|---|
| `--paper`, `--paper-line`, `--paper-margin`, `--paper-rule-size`, `--paper-shadow` | лист, линейка, красное поле, шаг линейки, мягкая тень листа (обводка и рассеянная тень) |
| `--paper-shadow-ink` | чернила всех теней кита и кабинета: `--color-shadow` темы сайта (светлая — цвет текста, тёмная — чёрный), без него — цвет текста. Волосяные обводки и линии остаются от текста |
| `--paper-grid`, `--paper-grid-size` | клетка фона |
| `--level-1…6`, `--level-N-text`, `--level-N-soft` | цвет уровня (язычок, ярлык), текст на нём, мягкая подложка |
| `--sticker-1…4`, `--sticker-text` | пастельные стикеры, папки-счётчики, плашки |
| `--sticker-1…4-ink`, `--sticker-ink-l`, `--theme-sticker-N-ink-l` | текст на стикере — оттенок стикера: на светлом тёмный (L 32 %), на тёмном светлый (L 92 %). Светлоту выбирает тема по контрасту: всем стикерам тёмной темы без палитры или отдельному тёмному стикеру палитры. Чернила вычисляются на корне темы: кто подменяет `--sticker-N` ниже по дереву (вид главной `plain`), подменяет и `--sticker-N-ink` |
| `--learn-success-text`, `--learn-warning-text`, `--learn-danger-text` | текст состояний кабинета: тема смешивает тон состояния с текстом так, чтобы на его подложке было 4,5:1 и в тёмной теме. Ошибка цветом фокуса («красная ручка») — только у тёплого фокуса |
| `--tape`, `--tape-edge` | скотч |
| `--stamp-success`, `--stamp-accent` | штампы «пройдено» и акцентный |
| `--font-hand`, `--font-hand-style` | рукописные подписи: акцентный шрифт темы, без него — курсив |
| `--hand-ink` | чернила рукописных пометок: в кабинете — цвет фокуса темы, подобранный читаемым; иначе акцент |
| `--note-shadow`, `--note-shadow-lift` | тень листков, стикеров и папок: в покое и приподнятая |
| `--button-secondary-border`, `--button-secondary-border-hover`, `--button-secondary-hover`, `--button-secondary-shadow`, `--button-secondary-shadow-hover`, `--button-secondary-lift` | «бумажная» вторичная кнопка темы кабинета: рамка, фон под курсором, тень и подъём; без них — рамка органа управления, как в админке |
| `--button-font-weight` | вес подписи мастер-кнопки (миксин `button-base`): в кабинете 800 (макеты), без него — `--font-weight-semibold`. Читают и `Button`, и кнопки серверного справочника (`.ref-button`). У `small` свой вес |
| `--font-weight-action` | вес видов «действие» во всех темах — 800: `TextLink`/`TextLinkButton` `action`, `Button` `highlight` и `xl`, раскрывашка `action`. Роль в `tokens/_semantic.scss`; число 800 в мастерах не пишут |
| `--button-highlight`, `--button-highlight-text` | вид кнопки `highlight` — яркая заливка на тёмной карточке («Следующий урок», «Начать с уровня…»), и жёлтый счётчик словаря; под курсором темнеет. В кабинете — роли темы `--learn-highlight`, `--learn-highlight-ink`; без темы — смесь горчичного уровня со стикером и текст; без кита — как главная |
| `--learn-highlight`, `--learn-highlight-ink` | «горчица» кнопки `highlight` и подпись на ней, их считает `learnThemeCss`: горчичный уровень палитры со стикером (тёмная тема без палитры — палитры макета), подпись — текст, поверхность или фон темы, что даёт 4,5:1, иначе белый или чёрный. Горчица, неотличимая от акцента (меньше 2:1, как в «Ночной»), — наоборот: заливка «текстом на акценте», подпись — акцентом |
| `--color-primary-accent` (`--learn-on-primary-accent`) | мелкие подписи «горчицей» на заливке акцентом: «Следующий урок», «С чего начать», буква выбранного ответа, «Пройден». Тема сдвигает горчицу к «тексту на акценте», пока не станет 4,5:1 к акценту; без темы — текст на акценте |
| `--learn-muted-ink` | приглушённый текст кабинета (`--color-text-muted`, `--color-neutral-text`): цвет темы, если он читается 4,5:1 и на приглушённой (`--color-surface-muted`) и «вдавленной» (`--color-surface-inset`) поверхности, иначе сдвинутый к тексту. Пары контраста темы сайта (`contrastPairs`) эти подложки не знают: их нет на сайте |
| `--learn-inverse-focus` и миксин `ui.primary-fill` | заливка главным цветом (`--color-primary`) с текстом на нём и кольцом фокуса, видимым на этой заливке: в кабинете — `--learn-inverse-focus` (цвет фокуса темы, если он отличается от акцента на 3:1, иначе текст на акценте), вне кабинета — текст на акценте. Все карточки с заливкой акцентом (`Card tone="inverse"`, «Следующий урок», итог теста уровня, «Продолжить», цель недели, выбранная вкладка) берут миксин, а не задают кольцо сами |
| `--font-title`, `--font-title-weight` | шрифт заголовков темы (цифры на папках, ярлыки уровней, логотип), без него — основной |

В админке и тёмной теме без своей палитры оттенки уровней и стикеров рассчитываются от акцента
(`oklch(from …)`). В браузерах без относительных цветов используются роли состояний.
Мягкая подложка уровня строится из итогового цвета уровня и поверхности. Уровни A1–C2 задают
порядок цветов в палитре.

## Сайт: блоки и тема

- Блоки — `packages/blocks`, стили на **CSS Modules** и **переменных темы**: `var(--color-accent)`,
  `var(--color-text)`, `var(--space-4)`, `var(--text-sm)`. Конкретных цветов и шрифтов в блоках нет:
  CSS блоков проверяет stylelint с теми же правилами цвета, что у админки. Запись медиазапросов
  диапазоном (`width >= …`) stylelint в блоках не требует: на сайт клиента заходят и со старых
  iPhone, а в Safari до 16.4 такой запрос не срабатывает.
- Серверные страницы API на теме сайта (ответ на форму без JavaScript, страница оплаты `/pay/<id>`) —
  тоже `.scss`: `apps/api/src/modules/leads/page.scss` и `apps/api/src/modules/learn/payment-page.scss`
  собираются в `page-css.ts` и `payment-page-css.ts` той же командой
  `pnpm --filter @averra/ui build:learn-css`. Оболочка у них общая —
  `apps/api/src/modules/shared/_message-page.scss` (шрифт, ссылки, фокус, карточка, кнопка главного
  действия не ниже 44 px). Шапка страницы оплаты — логотип школы, как в кабинете.
- Так же собираются личный кабинет и поиск: `cabinet/page.scss` и `search/page.scss` в той же папке
  `modules`. Они стоят внутри страницы сайта. Поиск берёт CSS мастеров блоков как есть
  (`ui/Button`, `ui/TextLink`, `breadcrumbs/Breadcrumbs`): поправили их — запустите ту же команду.
- Шкалы отступов и размеров текста (`--space-*`, `--text-*`, `--container`) общие для всех сайтов:
  тема их не меняет, так сохраняется ритм.

### Модель темы

Схема `Theme` в `packages/schema/src/theme.ts`; меняют её на экране [«Тема»](/averra-cms/admin/theme/).

| Поле | Значения | CSS-переменная |
|---|---|---|
| `colors.background` | фон страниц; все цвета — `#RRGGBB` | `--color-background` |
| `colors.surface` | полосы блоков, «Призыв», форма | `--color-surface` |
| `colors.text` | основной текст | `--color-text` |
| `colors.muted` | подписи, рамки полей формы | `--color-muted` |
| `colors.accent` | кнопки, ссылки, фокус | `--color-accent` |
| `colors.onAccent` | текст на кнопках | `--color-on-accent` |
| `colors.border` | рамки карточек «Преимуществ» и окон cookie (декор, без проверки контраста) | `--color-border` |
| `fonts.heading`, `fonts.body` | id из `themeFontIds` | `--font-heading`, `--font-body`, `--font-heading-weight` |
| `fonts.accent` (необязательно) | id из `themeFontIds` | `--font-accent`; не задан — `var(--font-heading)`. Для рукописных подписей и пометок в своих блоках; грузятся начертания 400 и жирное |
| `fonts.mono` (необязательно) | id из `themeFontIds` | `--font-mono`; не задан — моноширинный шрифт устройства (`ui-monospace, …`). Номера шагов, надзаголовки и код в своих блоках |
| `radius` | `none`, `small`, `medium`, `large` (0, 4, 8, 16 px) | `--radius` |
| `focus` (необязательно) | `#RRGGBB` — кольцо фокуса с клавиатуры (`:focus-visible` в `base.css`) | `--color-focus`; не задан — `colors.accent` |
| `browserColor` (необязательно) | роль темы `background`, `surface`, `text`, `accent` — строка браузера на телефоне | — (`<meta name="theme-color">`); не задан — фон |
| `background` (необязательно) | `{ mediaId, size: tile \| cover }` — фон-картинка страницы из медиатеки: узор или на всю страницу | — (правило `body` в `<style>` темы, `themeBackgroundCss`); цвет фона остаётся под картинкой |
| `windowCss` (необязательно) | свой CSS окон сайта, до 50 000 знаков; проверяется движком CSS своих блоков с областью `dialog[data-site-window][data-site-window]` (специфичность выше вида окна по умолчанию), «>» — дети `[data-site-window-content]`, то есть секции блоков; имена `@keyframes` — `site_window--…` | — (только на страницах с окном, `windowCssForPage`) |
| — (из `text` и `background`) | чернила теней (шапка, уведомление cookie, карточки кабинета): светлая тема — `text`, тёмная (фон темнее текста, `themeScheme`) — чёрный | `--color-shadow` |
| — (из `text` и `background`) | затемнение фона под окном сайта: чернила теней (`--color-shadow`) с прозрачностью 60 % | `--color-backdrop` |
| — (из `text` и `background`) | затемнение фото «Первого экрана» на фото: `coverScrim(colors)` | `--cover-scrim` |
| — (из `accent` и `onAccent`) | фон кнопки под курсором: `hoverColor(accent, onAccent)` и для «обратной» кнопки цвета `onAccent` | `--color-accent-hover`, `--color-on-accent-hover` |
| — (из `background`, `surface`, `text`) | подложка пункта меню шапки под курсором: `hoverBackground(colors)` — «Поверхность», если она отличается от фона ≥ 1,15:1, иначе `hoverColor(background, text)` | `--color-background-hover` |
| — (из `accent` и `text`) | подчёркивание пункта под курсором у наведения «Цвет акцента»: `accentLinkLine(accent, text)` — `none`, если акцент отличается от текста ≥ 3:1 (`LINK_TEXT_CONTRAST_MIN`, WCAG 1.4.1), иначе `underline` | `--accent-link-line` |

- **Контраст** — `themeContrast(colors)` в `@averra/schema`: пары, пороги и какие блокируют
  (`contrastPairs`). `ThemeInput` — `Theme` плюс блокирующие пары: им проверяют и админка, и API
  (`PUT /api/sites/:siteId/theme`). Показ числа — `formatContrast`, с округлением вниз. Почему так —
  [решение](/averra-cms/decisions/theme-contrast/).
- **Каждая переменная цвета** берётся хотя бы одним блоком — это проверяет
  `apps/renderer/src/lib/theme-roles.test.ts`. Новая роль без блока, который ею красит, уронит
  тест: цвет на экране «Тема» менялся бы впустую.
- **Наведение кнопок** — `hoverColor(base, text)` в `contrast.ts`: фон под курсором отличается от
  фона в покое не меньше чем на 1,15:1 (`HOVER_CONTRAST_MIN`) в любой теме, а текст кнопки на нём
  не хуже 4,5:1. Сначала сдвиг к цвету текста (тёмная кнопка светлеет), не держит контраст — в
  обратную сторону. Кнопка уже белая (чёрная), а текст на пределе — к тексту, с текстом не хуже 3:1
  (на миг наведения). Блоки берут `--color-accent-hover` вместо `filter: brightness()`: на тёмной
  кнопке яркость 1,08 не видна. Проверка — `contrast.test.ts` по всем готовым темам и крайним
  цветам.
- **Готовые темы** — `themePresets` (`theme-presets.ts`). Новая готовая тема проходит все пары, и
  блокирующие, и предупреждающую: это проверяет `contrast.test.ts`.
- **Из базы** тема читается только `readTheme`: тема до редактора тем (шесть цветов) получает
  линии из текста и фона, незнакомое поле — значение по умолчанию. В колонки — см.
  [Данные](/averra-cms/dev/data/).
- **В CSS** — `themeToCss` из `@averra/tokens`: одна строка `:root{…}` в `<head>` сайта и в
  предпросмотре. Блок берёт только переменные; заголовки — `font-weight:
  var(--font-heading-weight)` (уже в `base.css`).

### Шрифты сайта

Каталог — `fontCatalog` в `packages/tokens/src/fonts.ts`: у своего шрифта семейство, пакет
`@fontsource`, запасной стек, вес заголовков и жирного в тексте; у системного — только стек.
`themeFontFiles(theme)` — файлы темы: тексту 400 и жирный, заголовкам свой вес, подмножества
кириллица и латиница, только WOFF2. Плюс на каждый вес файл latin-ext с `unicode-range: U+20BD`:
у Fontsource знак ₽ лежит только там, а без него цены рисовались бы системным шрифтом. Браузер
качает этот файл, только когда на странице есть ₽. Внешних запросов нет.

У шрифтов, которым кабинет берёт много начертаний (Manrope, Caveat), в записи каталога стоит
`variable` — диапазон толщин. Они берутся из пакета `@fontsource-variable/<шрифт>`: один файл
`<prefix>-<подмножество>-wght-normal.woff2` на алфавит закрывает все веса, а `@font-face` получает
`font-weight: 400 700`. Caveat в кабинете — ~150 КБ на оба алфавита вместо ~300 КБ отдельными
начертаниями.

- **Сайт** — маршрут `/_fonts/[file].woff2` рендерера (`src/routes/fonts.ts`): при сборке пишет только
  файлы темы, с хешем содержимого в имени; `@font-face` с этими адресами — в `<head>` перед
  переменными темы. Caddy отдаёт `/_fonts/` с кешем на год.
- **Предпросмотр админки** — те же `@font-face`, файлы — адресами Vite (`theme/preview-fonts.ts`).
- Пути к файлам приходят из виртуального модуля `virtual:averra/font-files` — его даёт плагин
  `fontFilesPlugin` из `@averra/tokens/vite` (подключён в `astro.config.mjs` и `vite.config.ts`
  админки). Пакеты шрифтов — зависимости `@averra/tokens`, приложениям перечислять их не нужно.

**Как добавить шрифт:**

1. Проверьте лицензию (OFL или похожая, разрешающая раздавать файлы) и кириллицу на
   [fontsource.org](https://fontsource.org/).
2. Добавьте пакет `@fontsource/<шрифт>` в `packages/tokens/package.json` (версия не моложе суток).
   Если кабинету нужно больше трёх начертаний и у шрифта есть вариативная версия, —
   `@fontsource-variable/<шрифт>` и `variable: [мин, макс]` в записи каталога.
3. Id и подпись — в `themeFontIds` и `themeFontTitles` (`packages/schema/src/theme.ts`).
4. Запись в `fontCatalog`: `family`, `package`, `prefix` (начало имён файлов в `files/` пакета),
   `fallback`, `headingWeight`, `boldWeight` — только веса, которые в пакете есть.
5. `pnpm test`: тест `@averra/tokens` проверит, что каталог совпадает со схемой и каждый файл лежит в
   пакете.

Убрать шрифт так просто нельзя: его могли выбрать в теме. Сначала — значение на замену в
`readTheme`, иначе такие сайты получат системный шрифт.
