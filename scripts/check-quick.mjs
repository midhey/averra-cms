// Быстрая локальная проверка по изменённым файлам: линтер всегда, typecheck изменённых пакетов и
// всех зависимых, тесты рядом с правкой. Полный набор (`pnpm check` и весь e2e) идёт в CI. Что
// запускать по какому файлу — scripts/check-quick-plan.mjs и таблица в dev/testing.md.
//
// Флаги: --dry — показать план и выйти; --deep — тесты и зависимых пакетов (прежнее поведение);
// --full — полный набор, если менялись зависимости (lockfile); --typecheck-only — линтер и типы,
// например для pre-push. Основа сравнения — точка ответвления от CHECK_BASE (по умолчанию
// origin/master).
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { planFor } from './check-quick-plan.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const base = process.env.CHECK_BASE ?? 'origin/master'
// `--` от старой привычки `pnpm run x -- --flag` pnpm передаёт как есть: его пропускаем
const args = new Set(process.argv.slice(2).filter((arg) => arg !== '--'))
const known = ['--dry', '--deep', '--full', '--typecheck-only']
for (const arg of args) {
  if (!known.includes(arg)) {
    console.error(`check:quick: неизвестный флаг ${arg}. Есть: ${known.join(', ')}`)
    process.exit(2)
  }
}
const dry = args.has('--dry')
const typecheckOnly = args.has('--typecheck-only')

function run(command, commandArgs, { capture = false } = {}) {
  const result = spawnSync(command, commandArgs, {
    cwd: root,
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    // .cmd-обёртки Windows запускаются только через оболочку
    shell: process.platform === 'win32' && command !== process.execPath && command !== 'git',
  })
  if (result.error) throw result.error
  return result
}

// pnpm, из которого запущен скрипт: так он находится без PATH и в PowerShell, и в bash
function pnpm(pnpmArgs) {
  const exec = process.env.npm_execpath
  const script = exec && /\.(c|m)?js$/.test(exec)
  const result = script ? run(process.execPath, [exec, ...pnpmArgs]) : run(exec ?? 'pnpm', pnpmArgs)
  if (result.status !== 0) {
    console.error(`\ncheck:quick: упала команда pnpm ${pnpmArgs.join(' ')}`)
    process.exit(result.status ?? 1)
  }
}

// -z: пути с кириллицей и пробелами приходят как есть, без кавычек и \-кодов git
function git(gitArgs, separator = '\n') {
  const result = run('git', gitArgs, { capture: true })
  if (result.status !== 0) {
    console.error(`check:quick: git ${gitArgs.join(' ')} не сработал (есть ли ${base}?)`)
    process.exit(result.status ?? 1)
  }
  return result.stdout.split(separator).filter(Boolean)
}

// Пакеты workspace: папки из pnpm-workspace.yaml (`dir/*` или `dir`) и их связи через workspace:*
function readWorkspace() {
  const yaml = readFileSync(join(root, 'pnpm-workspace.yaml'), 'utf8')
  const globs = []
  let inPackages = false
  for (const line of yaml.split(/\r?\n/)) {
    if (/^packages:/.test(line)) inPackages = true
    else if (/^\S/.test(line)) inPackages = false
    else if (inPackages) {
      const match = /^\s+-\s+['"]?([^'"#\s]+)/.exec(line)
      if (match?.[1]) globs.push(match[1])
    }
  }
  const dirs = globs.flatMap((glob) => {
    if (!glob.endsWith('/*')) return [glob]
    const parent = glob.slice(0, -2)
    if (!existsSync(join(root, parent))) return []
    return readdirSync(join(root, parent), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => `${parent}/${entry.name}`)
  })
  const packages = dirs
    .filter((dir) => existsSync(join(root, dir, 'package.json')))
    .map((dir) => ({
      dir,
      json: JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')),
    }))
  const names = new Set(packages.map(({ json }) => json.name))
  return packages.map(({ dir, json }) => ({
    name: json.name,
    dir,
    deps: Object.keys({ ...json.dependencies, ...json.devDependencies }).filter((dep) =>
      names.has(dep),
    ),
    test: Boolean(json.scripts?.test),
    typecheck: Boolean(json.scripts?.typecheck),
  }))
}

// Точка ответвления, а не вершина base: иначе после git fetch чужие правки master (тот же
// lockfile) считались бы своими
const fork = git(['merge-base', 'HEAD', base])[0]
const changed = [
  ...new Set([
    ...git(['diff', '--name-only', '-z', '--no-renames', '--no-relative', fork], '\0'),
    ...git(['ls-files', '--others', '--exclude-standard', '-z'], '\0'),
  ]),
]

const short = fork.slice(0, 9)
if (changed.length === 0) {
  console.log(`check:quick: изменений относительно ${base} (${short}) нет, проверять нечего`)
  process.exit(0)
}

const workspace = readWorkspace()
const plan = planFor(changed, workspace, {
  deep: args.has('--deep'),
  full: args.has('--full'),
  exists: (file) => existsSync(join(root, file)),
})

// Старая основа сравнивает с давней точкой и тянет в проверку лишнее. Возраст — от последнего
// git fetch (время FETCH_HEAD), а не от даты коммита: в тихую неделю без коммитов свежая основа
// выглядела бы старой. Без FETCH_HEAD (свежий клон, fetch ещё не было) — по дате вершины base
function lastFetchTime() {
  // --git-path знает, где FETCH_HEAD у рабочей копии из git worktree; путь — от корня
  const path = git(['rev-parse', '--git-path', 'FETCH_HEAD'])[0]
  const file = path && (isAbsolute(path) ? path : join(root, path))
  if (file && existsSync(file)) return statSync(file).mtimeMs
  return Number(git(['log', '-1', '--format=%ct', base])[0]) * 1000
}
const fetchAge = Math.floor((Date.now() - lastFetchTime()) / 86_400_000)

function printPlan() {
  const list = (items) => (items.length > 0 ? items.join(', ') : '—')
  console.log(`check:quick: основа ${short} (точка ответвления от ${base})`)
  if (fetchAge > 7) {
    console.log(`  git fetch не было ${fetchAge} дн.: сделайте его, иначе основа ${base} старая`)
  }
  console.log(`  изменённых файлов: ${changed.length}`)
  console.log('  линтер: весь репозиторий')
  if (plan.styleGuards)
    console.log('  стилевые проверки: @averra/ui (компиляция scss, токены, var)')
  if (plan.styleOnly) {
    console.log('  режим «только стили»: без typecheck, e2e и тестов, которые CSS не читают')
  }
  const typecheckNote = plan.typecheckAll ? ' (все пакеты)' : ''
  console.log(`  typecheck${typecheckNote}: ${list(plan.typecheck)}`)
  if (typecheckOnly) {
    console.log('  тесты: не запускаются (--typecheck-only)')
  } else {
    if (plan.tests.size === 0) console.log('  тесты: —')
    for (const [name, paths] of plan.tests) {
      console.log(`  тесты ${name}: ${paths === 'all' ? 'все' : paths.join(' ')}`)
    }
    if (plan.scriptsTests) console.log('  тесты scripts/: node --test')
    if (plan.docs) console.log('  документация: astro check и сборка со ссылками')
  }
  if (plan.lintOnly.length > 0) console.log(`  только линтер: ${list(plan.lintOnly)}`)
  for (const note of plan.notes) console.log(`  ${note}`)
}

printPlan()
if (dry) process.exit(0)

pnpm(['lint'])
if (plan.typecheck.length > 0) {
  const filters = plan.typecheck.flatMap((name) => ['--filter', name])
  pnpm(['-r', ...filters, '--if-present', 'run', 'typecheck'])
}
if (!typecheckOnly) {
  if (plan.styleGuards && !plan.tests.has('@averra/ui')) {
    pnpm(['--filter', '@averra/ui', 'run', 'test'])
  }
  // По одному пакету: каждый Vitest сам берёт все ядра, а пакеты разом переподписывают CPU
  for (const [name, paths] of plan.tests) {
    if (paths === 'all') pnpm(['--filter', name, 'run', 'test'])
    // В разделе может не быть тестов: пустой выбор — не ошибка
    else pnpm(['--filter', name, 'exec', 'vitest', 'run', '--passWithNoTests', ...paths])
  }
  if (plan.scriptsTests) {
    const result = run(process.execPath, ['--test', 'scripts/*.test.mjs'])
    if (result.status !== 0) {
      console.error('\ncheck:quick: упали тесты scripts/')
      process.exit(result.status ?? 1)
    }
  }
  if (plan.docs) pnpm(['docs:build'])
}

console.log('')
if (plan.styleOnly) {
  console.log('check:quick: только стили — typecheck и остальные тесты не нужны (Vitest заменяет')
  console.log('  CSS пустым), e2e не нужен; остальное — CI на pull request.')
  console.log('  Посмотрите глазами на стенде 1440 и 390, светлая и тёмная тема.')
} else if (plan.lookAt.length > 0) {
  console.log('check:quick: менялся интерфейс — посмотрите глазами на стенде 1440 и 390')
}
if (plan.learnCss) {
  console.log('check:quick: менялись исходники CSS серверных страниц — pnpm --filter @averra/ui')
  console.log('  build:learn-css, иначе собранный CSS устареет и упадёт learn-css.test.ts')
}
if (plan.smoke || plan.e2eSpecs.length > 0) {
  console.log('check:quick: e2e затронутой области:')
  const specs = plan.e2eSpecs.length > 0 ? plan.e2eSpecs.join(' ') : 'tests/<файл области>'
  console.log(`  pnpm --filter @averra/e2e exec playwright test ${specs}`)
  console.log('  pnpm --filter @averra/e2e exec playwright test --grep @smoke')
}
// Зависимые, у которых проверены только типы: их поведение проверит CI
const untested = plan.typecheck.filter(
  (name) => !plan.tests.has(name) && workspace.find((pkg) => pkg.name === name)?.test,
)
if (!typecheckOnly && !plan.full && untested.length > 0) {
  console.log(`check:quick: тесты ${untested.join(', ')} не запускались (typecheck прошёл) —`)
  console.log('  полный набор идёт в CI на pull request; локально — check:quick --deep')
}
console.log(
  plan.deps && !plan.full
    ? 'check:quick: зелёный, без полного набора тестов'
    : 'check:quick: зелёный',
)
