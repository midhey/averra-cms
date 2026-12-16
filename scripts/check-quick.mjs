// Быстрая локальная проверка: линтер, типы и тесты только тех пакетов, что изменились
// относительно origin/master (и тех, что от них зависят). Полный набор (`pnpm check` и весь e2e)
// идёт в CI. Основа сравнения — CHECK_BASE, по умолчанию origin/master.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const base = process.env.CHECK_BASE ?? 'origin/master'

function run(command, args, { capture = false } = {}) {
  const result = spawnSync(command, args, {
    stdio: capture ? ['ignore', 'pipe', 'inherit'] : 'inherit',
    encoding: 'utf8',
    // .cmd-обёртки Windows запускаются только через оболочку
    shell: process.platform === 'win32' && command !== process.execPath && command !== 'git',
  })
  if (result.error) throw result.error
  return result
}

// pnpm, из которого запущен скрипт: так он находится без PATH и в PowerShell, и в bash
function pnpm(args) {
  const exec = process.env.npm_execpath
  const script = exec && /\.(c|m)?js$/.test(exec)
  const result = script ? run(process.execPath, [exec, ...args]) : run(exec ?? 'pnpm', args)
  if (result.status !== 0) {
    console.error(`\ncheck:quick: упала команда pnpm ${args.join(' ')}`)
    process.exit(result.status ?? 1)
  }
}

function git(args) {
  const result = run('git', args, { capture: true })
  if (result.status !== 0) {
    console.error(`check:quick: git ${args.join(' ')} не сработал (есть ли ${base}?)`)
    process.exit(result.status ?? 1)
  }
  return result.stdout.split('\n').filter(Boolean)
}

// Изменённые файлы: коммиты и правки против основы плюс новые, ещё не добавленные в git
const changed = [
  ...new Set([
    // core.quotePath=false: путь с кириллицей git иначе печатает в кавычках с \-кодами, и он не
    // совпал бы ни с одним правилом ниже
    ...git(['-c', 'core.quotePath=false', 'diff', '--name-only', base]),
    ...git(['-c', 'core.quotePath=false', 'ls-files', '--others', '--exclude-standard']),
  ]),
]

if (changed.length === 0) {
  console.log(`check:quick: изменений относительно ${base} нет, проверять нечего`)
  process.exit(0)
}
console.log(`check:quick: изменённых файлов относительно ${base}: ${changed.length}`)

// Общие файлы затрагивают все пакеты: зависимости, версии и настройки инструментов
const shared = /^(pnpm-lock\.yaml|pnpm-workspace\.yaml|biome\.jsonc?|tsconfig[^/]*\.json)$/
const everything = changed.some((file) => shared.test(file))
// Сам корень исключён: его скрипты typecheck и test заново запускают `pnpm -r` по всем пакетам
const packages = ['--filter', everything ? '*' : `...[${base}]`, '--filter', '!averra-cms']
if (everything) console.log('check:quick: менялись общие файлы корня, проверяются все пакеты')

// Тесты deploy гоняют настоящий bash и на Windows идут десятки минут, поэтому здесь они выбираются
// по изменённым файлам, а весь набор идёт в CI. 'all' — весь набор, массив — фильтры Vitest
// (подстроки пути, от папки deploy), пустой массив — ничего
function deployTests() {
  // Новая версия Vitest или Node (lockfile) может сломать и bash-тесты: тогда — весь набор
  if (changed.some((file) => /^pnpm-(lock|workspace)\.yaml$/.test(file))) return 'all'
  const filters = new Set()
  for (const file of changed) {
    if (!file.startsWith('deploy/')) continue
    const name = file.slice('deploy/'.length)
    if (name === 'install.sh' || /^(Dockerfile|Caddyfile|compose[^/]*\.yaml)$/.test(name)) {
      filters.add('tests/install.test.ts')
    } else if (name === 'averra.sh') {
      // install.sh ставит службы самим averra.sh (install-units), а install.test.ts сверяет общий
      // с install.sh кусок текста: правка averra.sh задевает и его
      filters.add('tests/averra-')
      filters.add('tests/install.test.ts')
    } else if (name.startsWith('src/') || name === 'servers.example.txt') {
      filters.add('tests/fleet.test.ts')
    } else if (/^tests\/[^/]+\.test\.ts$/.test(name)) {
      // Удалённый файл теста запускать нечего, а фильтр без файлов Vitest считает ошибкой
      // Путь от корня репозитория, а не от папки, откуда запущен скрипт
      if (existsSync(new URL(`../${file}`, import.meta.url))) filters.add(name)
    } else {
      // Общие помощники тестов (fake-docker.sh, bash.ts, averra-server.ts) и настройки пакета
      return 'all'
    }
  }
  // Из пакетов workspace deploy зависит только от @averra/schema, и только src/fleet.ts: правке
  // схемы хватает fleet.test.ts, а bash-тесты от неё не зависят
  if (everything || changed.some((file) => file.startsWith('packages/schema/'))) {
    filters.add('tests/fleet.test.ts')
  }
  return [...filters]
}

pnpm(['lint'])
pnpm(['-r', ...packages, '--if-present', 'run', 'typecheck'])
pnpm(['-r', ...packages, '--filter', '!@averra/deploy', '--if-present', 'run', 'test'])

const deploy = deployTests()
if (deploy === 'all') {
  console.log('\ncheck:quick: deploy — весь набор тестов')
  pnpm(['--filter', '@averra/deploy', 'run', 'test'])
} else if (deploy.length > 0) {
  console.log(`\ncheck:quick: deploy — только ${deploy.join(', ')} (весь набор — в CI)`)
  pnpm(['--filter', '@averra/deploy', 'exec', 'vitest', 'run', ...deploy])
}

if (everything || changed.some((file) => file.startsWith('apps/docs/'))) {
  pnpm(['docs:build'])
}
console.log('\ncheck:quick: зелёный')
