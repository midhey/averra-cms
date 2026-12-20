// Линт SCSS: конфиг frontend-kit (f904954) — стандартный набор правил SCSS и три правила кита.
// Biome SCSS не разбирает, поэтому стили проверяет stylelint (pnpm lint). Отличие от кита одно:
// в CSS-модулях админки классы в camelCase (styles.navLink) и разрешён :global.
// Правила токенов (dev/styles.md) тоже здесь, а не только в тесте check-tokens: тест видит
// @averra/ui и админку, а stylelint — ещё и CSS блоков сайта и серверные страницы API

const kebabOrBem =
  '^[a-z][a-z0-9]*(?:-[a-z0-9]+)*(?:__(?:[a-z0-9]+(?:-[a-z0-9]+)*))?(?:--(?:[a-z0-9]+(?:-[a-z0-9]+)*))?$'

// Цвет пишется только ролью темы: сырые функции цвета — в токенах и темах
const colorFunctions = [
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
]

// Палитра и примитивы радиусов, теней и шкалы текста — сырьё для ролей, в компонентах их нет
const rawTokens = [
  '/var\\(\\s*--palette-/',
  '/var\\(\\s*--(radius-(small|medium|round)|shadow-(small|surface)|type-\\d+)\\s*[,)]/',
]

// Мастер-кнопка, ссылка и поля — компоненты из apps/admin/src/ui: размер, поля, кегль и цвет у них
// задают пропсы (size, variant, tone). Правило страницы по тегу (`.row > button`, `.card a`)
// молча перебивает мастер, поэтому в модулях админки тег a/button/input/select/textarea в
// селекторе запрещён. Законное исключение (сброс ссылки внутри мастера, :focus-visible поля) —
// строкой `stylelint-disable-next-line selector-disallowed-list -- причина` над правилом
const masterTags = '/(?:^|[\\s>+~(,])(?:a|button|input|select|textarea)(?![\\w-])/'
const masterTagRule = [
  [masterTags],
  {
    splitList: true,
    message:
      'Тег мастера (a, button, input, select, textarea) в селекторе страницы перебивает компонент: ' +
      'вид — пропсом мастера, место в сетке — классом на обёртке',
  },
]

const tokenRulesOff = {
  'color-no-hex': null,
  'color-named': null,
  'function-disallowed-list': null,
  'declaration-property-value-disallowed-list': null,
}

/** @type {import('stylelint').Config} */
export default {
  extends: ['stylelint-config-standard-scss'],
  rules: {
    'selector-class-pattern': [kebabOrBem, { message: 'Классы — kebab-case или BEM' }],
    'scss/at-use-no-unnamespaced': true,
    'scss/load-no-partial-leading-underscore': true,
    'scss/no-global-function-names': true,
    'color-no-hex': [
      true,
      { message: 'Цвет — ролью темы (var(--color-…)), HEX — только в токенах' },
    ],
    'color-named': ['never', { message: 'Цвет — ролью темы, именованный цвет — только в токенах' }],
    'function-disallowed-list': [
      colorFunctions,
      {
        message: 'Цвет — ролью темы; color-mix() с ролями можно, rgb()/oklch() — только в токенах',
      },
    ],
    'declaration-property-value-disallowed-list': [
      { '/.*/': rawTokens },
      { message: 'Палитра и примитивы — только в токенах и темах, в стилях — роли' },
    ],
  },
  overrides: [
    {
      files: ['**/*.module.scss', '**/*.module.css'],
      rules: {
        'selector-class-pattern': [
          '^[a-z][a-zA-Z0-9]*$',
          { message: 'Классы CSS-модулей — camelCase: в коде это styles.имяКласса' },
        ],
        'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global'] }],
      },
    },
    {
      // Здесь роли и объявляются: палитра, примитивы и цвета тем
      files: ['packages/ui/src/foundation/tokens/**', 'packages/ui/src/themes/**'],
      rules: tokenRulesOff,
    },
    {
      // Блоки сайта открывают посетители клиента, в том числе на старых iOS: медиазапросы с
      // диапазоном (width >= …) там не работают до Safari 16.4, поэтому запись min-/max- остаётся
      files: ['packages/blocks/**/*.css'],
      rules: { 'media-feature-range-notation': null },
    },
    {
      // Админка: размеры — ui.rem() и токены, ширина экрана — ui.breakpoint()/breakpoint-down().
      // Сырой px остаётся у толщины линий (рамка, тень, кольцо): в rem она размывается на
      // дробных пикселях
      files: ['apps/admin/src/**/*.scss'],
      rules: {
        'unit-disallowed-list': [
          ['px'],
          {
            ignoreProperties: {
              px: ['/^border/', 'box-shadow', '/^outline/', 'text-decoration-thickness'],
            },
            message: 'Размер — ui.rem() или токен; px — только у толщины рамки, тени и кольца',
          },
        ],
        'media-feature-name-disallowed-list': [
          ['/^(min-|max-)?width$/'],
          { message: 'Ширина экрана — ui.breakpoint() или ui.breakpoint-down()' },
        ],
      },
    },
    {
      // Страницы админки и кабинета не переопределяют мастер по тегу (см. masterTagRule)
      files: ['apps/admin/src/**/*.module.scss'],
      rules: { 'selector-disallowed-list': masterTagRule },
    },
    {
      // Сами мастера владеют своей разметкой: Field стилит свой input, Button — свой button
      files: ['apps/admin/src/ui/**/*.module.scss'],
      rules: { 'selector-disallowed-list': null },
    },
    {
      // Кит: мастер-компоненты и справочник — ширина экрана только шкалой кита. Шкалу объявляют
      // foundation (миксины breakpoint) и темы, поэтому они в список не входят
      files: ['packages/ui/src/*.scss', 'packages/ui/src/components/**/*.scss'],
      rules: {
        'media-feature-name-disallowed-list': [
          ['/^(min-|max-)?width$/'],
          {
            message:
              'Ширина экрана — ui.breakpoint() или ui.breakpoint-down() (small, tablet, medium, wide)',
          },
        ],
      },
    },
  ],
}
