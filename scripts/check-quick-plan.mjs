// Что проверять в check:quick по списку изменённых файлов. Чистая функция без git и pnpm: таблица
// «что поменял → что запускать локально → что остаётся CI» (dev/testing.md) проверяется тестом
// check-quick-plan.test.mjs, а исполняет план scripts/check-quick.mjs

// Зависимости и их версии задевают всё: честный полный набор, но только по --full
const ROOT_DEPS = /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc)$/
// Корневые настройки TypeScript меняют только типы: тесты от них не зависят
const ROOT_TYPES = /^tsconfig[^/]*\.json$/
// Настройки линтеров и корневой package.json: линтер идёт всегда, остальное от них не зависит
const LINT_CONFIG = /^(biome\.jsonc?|\.stylelintrc[^/]*|stylelint\.config\.[cm]?js)$/
const STYLE = /\.s?css$/
// Исходники CSS серверных страниц (packages/ui/tools/learn-css.ts собирает их в модули API):
// справочник — learn-server.scss, раскладка _learn-reference.scss, learn.scss и всё, что они
// подключают; страницы ответа на форму, кабинета и оплаты — leads/page.scss, cabinet/page.scss,
// learn/payment-page.scss и их общая оболочка shared/_message-page.scss; страница поиска —
// search/page.scss и CSS мастеров блоков, которые она берёт как есть.
// components/_index.scss пробрасывает все компоненты: компиляция читает каждый файл папки
const LEARN_CSS = [
  /^packages\/ui\/src\/(learn(-server)?|_learn-reference)\.scss$/,
  /^apps\/api\/src\/modules\/((cabinet|leads|search)\/page|learn\/payment-page|shared\/_message-page)\.scss$/,
  /^packages\/ui\/src\/components\//,
  /^packages\/ui\/src\/themes\/_learn\.scss$/,
  /^packages\/ui\/src\/foundation\/(_index\.scss|config\/|tokens\/|tools\/)/,
  /^packages\/ui\/src\/foundation\/(base\/_global|utilities\/_accessibility)\.scss$/,
  /^packages\/blocks\/src\/(ui\/(Button|LogoText|TextLink)|breadcrumbs\/Breadcrumbs)\.module\.css$/,
]
const UNIT_TEST = /\.test\.tsx?$/
// Текст рядом с кодом пакета ни типы, ни тесты не меняет
const TEXT = /\.md$/
// Интерфейс, который надо посмотреть глазами: тесты и tsc не видят вёрстку
const UI_CODE = /^(apps\/admin|apps\/renderer|packages\/blocks)\/.*\.(tsx|astro)$/
// Пакеты, правку которых ловит e2e: области сценариев и @smoke
const E2E_AREA = new Set(['@averra/admin', '@averra/api', '@averra/renderer'])

/**
 * План проверок.
 *
 * @param {string[]} changed пути от корня репозитория через `/`
 * @param {{ name: string, dir: string, deps: string[], test: boolean, typecheck: boolean }[]} workspace
 *   пакеты workspace без корня: `deps` — имена пакетов workspace, от которых пакет зависит
 * @param {{ deep?: boolean, full?: boolean, exists?: (file: string) => boolean }} [options]
 *   `deep` — тесты и зависимых пакетов, `full` — полный набор при правке зависимостей, `exists` —
 *   есть ли файл в рабочем дереве (удалённый тест запускать нечего)
 */
export function planFor(changed, workspace, options = {}) {
  const { deep = false, full = false, exists = () => true } = options
  const byName = new Map(workspace.map((pkg) => [pkg.name, pkg]))
  const packageOf = (file) => workspace.find(({ dir }) => file.startsWith(`${dir}/`))

  // Пакеты, чьи типы проверяются сами по себе, и пакеты, чьи типы проверяются вместе со всеми
  // зависимыми: правка кода пакета может сломать типы у тех, кто его импортирует (SPD-15)
  const typecheckSelf = new Set()
  const typecheckWithDependents = new Set()
  /** @type {Map<string, 'all' | string[]>} */
  const tests = new Map()
  const addTests = (name, paths) => {
    const prev = tests.get(name)
    if (prev === 'all' || paths === 'all') tests.set(name, 'all')
    else tests.set(name, [...new Set([...(prev ?? []), ...paths])])
  }

  const plan = {
    deps: false,
    full: false,
    typecheckAll: false,
    styleGuards: false,
    learnCss: false,
    docs: false,
    scriptsTests: false,
    smoke: false,
    deep,
    styleOnly: false,
    typecheck: /** @type {string[]} */ ([]),
    tests,
    lookAt: /** @type {string[]} */ ([]),
    e2eSpecs: /** @type {string[]} */ ([]),
    lintOnly: /** @type {string[]} */ ([]),
    notes: /** @type {string[]} */ ([]),
  }
  const notes = new Set()
  const e2eSpecs = new Set()
  // Есть ли правки, кроме стилей: тогда это не режим «только стили»
  let beyondStyles = false

  for (const file of changed) {
    if (ROOT_DEPS.test(file)) {
      plan.deps = true
      beyondStyles = true
      continue
    }
    if (ROOT_TYPES.test(file)) {
      plan.typecheckAll = true
      beyondStyles = true
      continue
    }
    if (LINT_CONFIG.test(file)) {
      plan.lintOnly.push(file)
      beyondStyles = true
      continue
    }
    if (file === 'package.json' || file.startsWith('scripts/')) {
      plan.scriptsTests = true
      beyondStyles = true
      continue
    }
    if (file.startsWith('.github/')) {
      notes.add('менялись workflow GitHub: их проверит сам CI на pull request')
      beyondStyles = true
      continue
    }
    if (file.startsWith('apps/docs/')) {
      plan.docs = true
      typecheckSelf.add('@averra/docs')
      beyondStyles = true
      continue
    }
    const pkg = packageOf(file)
    const rel = pkg ? file.slice(pkg.dir.length + 1) : file
    // deploy выбирает тесты по своим правилам раньше стилей и текста: servers.example.txt и т. п.
    if (pkg?.name === '@averra/deploy') {
      typecheckSelf.add(pkg.name)
      const picked = deployTests(rel)
      addTests(pkg.name, picked === 'all' ? 'all' : picked.filter((path) => existsTest(path)))
      beyondStyles = true
      continue
    }
    if (STYLE.test(file)) {
      plan.styleGuards = true
      plan.lookAt.push(file)
      if (LEARN_CSS.some((source) => source.test(file))) plan.learnCss = true
      // Тесты, которые читают сам текст CSS: Vitest заменяет импорт стилей пустым, но эти — нет
      for (const [name, paths] of styleTests(pkg?.name, rel)) addTests(name, paths)
      continue
    }
    beyondStyles = true
    // Новый импорт между папками админки ломает таблицу adminSections, а сверяет её тест scripts/
    if (pkg?.name === '@averra/admin' && rel.startsWith('src/')) plan.scriptsTests = true
    if (!pkg || TEXT.test(file)) {
      // README, AGENTS.md, .gitignore и прочее вне пакетов: только линтер
      plan.lintOnly.push(file)
      continue
    }
    if (pkg.name === '@averra/e2e') {
      typecheckSelf.add(pkg.name)
      if (rel.endsWith('.spec.ts')) {
        if (exists(file)) e2eSpecs.add(rel)
      } else {
        // Фикстуры и помощники задевают все сценарии: хотя бы @smoke
        plan.smoke = true
      }
      continue
    }
    if (UNIT_TEST.test(rel)) {
      // Тест не импортирует никто, кроме Vitest: зависимым его правка ничего не ломает
      typecheckSelf.add(pkg.name)
      if (exists(file)) addTests(pkg.name, [rel])
      continue
    }
    typecheckWithDependents.add(pkg.name)
    if (pkg.name === '@averra/api' && /^(drizzle\/|src\/db\/schema(\.ts$|\/))/.test(rel)) {
      addTests(pkg.name, ['src/db/'])
    } else {
      addTests(pkg.name, nearTests(pkg.name, rel))
    }
    if (UI_CODE.test(file)) plan.lookAt.push(file)
    if (E2E_AREA.has(pkg.name)) plan.smoke = true
  }

  function existsTest(path) {
    // Фильтр-подстрока (tests/averra-) — не файл, его не проверить
    return !path.endsWith('.test.ts') || exists(`deploy/${path}`)
  }

  // Схему из deploy читает только pnpm fleet: его тесты — миллисекунды, скрипты сервера от неё
  // не зависят (SPD-2)
  if (typecheckWithDependents.has('@averra/schema') && byName.has('@averra/deploy')) {
    addTests('@averra/deploy', ['tests/fleet.test.ts'])
  }

  // Итоговый набор typecheck: изменённые плюс все зависимые, транзитивно
  const selected = new Set(typecheckSelf)
  for (const name of dependentsOf([...typecheckWithDependents], workspace)) selected.add(name)

  if (plan.deps && full) {
    plan.full = true
    plan.typecheckAll = true
    plan.docs = true
    plan.scriptsTests = true
    plan.styleGuards = true
    for (const pkg of workspace) if (pkg.test) tests.set(pkg.name, 'all')
  } else if (plan.deps) {
    // Новая версия TypeScript или библиотеки ломает типы где угодно, а typecheck всех — минуты.
    // Тесты всех пакетов — это полный pnpm check (30+ минут на Windows): только по --full или в CI
    plan.typecheckAll = true
    notes.add(
      'менялись зависимости (lockfile, workspace или .npmrc): полный набор тестов здесь не идёт — ' +
        'его проверит CI на pull request, локально — check:quick --full (30+ минут на Windows)',
    )
  }

  if (deep && !plan.full) {
    // Прежнее поведение: тесты всех зависимых. deploy и тут выбирается по файлам — весь его набор
    // на Windows идёт десятки минут
    for (const name of dependentsOf([...typecheckWithDependents], workspace)) {
      if (name !== '@averra/deploy' && byName.get(name)?.test) tests.set(name, 'all')
    }
  }

  const all = plan.typecheckAll ? workspace.map((pkg) => pkg.name) : [...selected]
  plan.typecheck = all.filter((name) => byName.get(name)?.typecheck).sort()
  for (const [name, paths] of tests) {
    // Пакет без тестов (e2e, docs) или пустой выбор: запускать нечего, а пустой список фильтров
    // Vitest понял бы как «все тесты»
    if (!byName.get(name)?.test || (paths !== 'all' && paths.length === 0)) tests.delete(name)
  }
  plan.styleOnly = plan.styleGuards && !beyondStyles
  plan.e2eSpecs = [...e2eSpecs].sort()
  plan.notes = [...notes]
  return plan
}

/** Пакеты из `names` и все, кто от них зависит (по dependencies и devDependencies) */
export function dependentsOf(names, workspace) {
  const result = new Set(names)
  let grew = true
  while (grew) {
    grew = false
    for (const pkg of workspace) {
      if (result.has(pkg.name)) continue
      if (pkg.deps.some((dep) => result.has(dep))) {
        result.add(pkg.name)
        grew = true
      }
    }
  }
  return result
}

/**
 * Разделы админки, правку которых можно проверить не всеми её тестами: папка раздела → папки
 * тестов, которые (через любые файлы) импортируют его код. Остальные папки общие — test, ui,
 * forms, format, editor, media, seo, styles, theme и любая новая — запускают все тесты
 * админки: одну ui импортируют ~170 файлов. Таблицу сверяет с импортами тест
 * check-quick-plan.test.mjs: новый импорт раздела из другой папки уронит его, а не пропустит тесты
 */
export const adminSections = new Map([
  [
    'custom-blocks',
    ['custom-blocks', 'editor', 'learn', 'publish', 'record-types', 'records', 'screens', 'status'],
  ],
  // Единственный тест dev/ — production-build.test.ts: витрины не должны попасть в боевую сборку
  ['dev', ['dev']],
  ['export', ['export']],
  ['footer', ['footer', 'screens']],
  ['header', ['header', 'editor', 'footer', 'screens']],
  ['invitations', ['invitations']],
  ['leads', ['leads', 'editor', 'screens']],
  ['learn', ['learn', 'editor', 'screens']],
  ['learn-app', ['learn-app', 'learn', 'editor', 'screens']],
  ['mail', ['mail', 'screens']],
  ['notifications', ['notifications', 'editor', 'screens']],
  [
    'pages',
    [
      'pages',
      'editor',
      'footer',
      'header',
      'learn',
      'publish',
      'record-types',
      'records',
      'screens',
      'status',
    ],
  ],
  ['preview', ['preview']],
  ['publish', ['publish', 'screens']],
  ['screens', ['screens']],
  ['setup', ['setup', 'screens']],
  ['shell', ['shell', 'screens']],
  ['status', ['status', 'screens']],
  ['tokens', ['tokens', 'screens']],
])

// Тесты рядом с правкой: модуль API или раздел админки. Общие файлы задевают весь пакет. Папка —
// с `/` на конце: Vitest фильтрует по подстроке пути, и `src/modules/site` иначе зацепил бы
// `src/modules/sites`
function nearTests(name, rel) {
  const parts = rel.split('/')
  const [top, dir, sub] = parts
  if (name === '@averra/api') {
    // modules/shared читают почти все модули, а своих тестов в нём нет
    if (top === 'src' && dir === 'modules' && sub !== 'shared' && parts.length > 3) {
      return [`src/modules/${sub}/`]
    }
    // Остальное в src — общее: mail, auth, db, publish, notifications и файлы корня (app.ts,
    // testing.ts) нужны модулям, и тест модуля их проверяет. Без папки раздела фильтр не выбрал
    // бы ни одного теста, а --passWithNoTests выдал бы это за успех
    return 'all'
  }
  if (name === '@averra/admin' && top === 'src' && parts.length > 2) {
    const folders = adminSections.get(dir)
    if (folders) return folders.map((folder) => `src/${folder}/`)
  }
  // Общие папки и файлы корня src админки (api.ts, main.tsx, router.tsx), а также маленькие
  // пакеты целиком: schema 6 с, blocks 16 с, tokens 2 с, renderer 5 с, mcp 25 с
  return 'all'
}

// Стили видят только тесты, которые читают текст CSS с диска. Возвращает пары «пакет → фильтры»
function styleTests(name, rel) {
  if (name === '@averra/blocks') {
    const parts = rel.split('/')
    // Блоки читают CSS своей папки (SiteHeader.module.css), а base.css в корне src — тесты
    // behaviors и custom; theme-roles.test.ts рендерера сверяет переменные темы со всеми блоками
    return [
      [name, parts.length > 2 ? [`src/${parts[1]}/`] : 'all'],
      ['@averra/renderer', ['src/lib/theme-roles.test.ts']],
    ]
  }
  // Список имён в _site-theme.scss site-theme.test.ts читает как текст
  if (name === '@averra/admin' && /^src\/theme\/[^/]+\.scss$/.test(rel)) {
    return [[name, ['src/theme/site-theme.test.ts']]]
  }
  return []
}

// Тесты deploy гоняют настоящий bash и на Windows идут десятки минут: выбор по файлу. 'all' — весь
// набор, массив — фильтры Vitest (подстроки пути от папки deploy)
function deployTests(rel) {
  // Установщик с --external-db проверяет и averra-external-db.test.ts
  if (rel === 'install.sh') return ['tests/install.test.ts', 'tests/averra-external-db.test.ts']
  if (/^(Dockerfile|Caddyfile|compose[^/]*\.yaml)$/.test(rel)) return ['tests/install.test.ts']
  // install.sh ставит службы самим averra.sh (install-units), а install.test.ts сверяет общий с
  // install.sh кусок текста: правка averra.sh задевает и его
  if (rel === 'averra.sh') return ['tests/averra-', 'tests/install.test.ts']
  if (rel.startsWith('src/') || rel === 'servers.example.txt') return ['tests/fleet.test.ts']
  if (/^tests\/[^/]+\.test\.ts$/.test(rel)) return [rel]
  // Общие помощники тестов (fake-docker.sh, bash.ts, averra-server.ts) и настройки пакета
  return 'all'
}
