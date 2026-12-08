// Быстрая локальная проверка: линтер, типы и тесты только тех пакетов, что изменились
// относительно origin/master (и тех, что от них зависят). Полный набор (`pnpm check` и весь e2e)
// идёт в CI. Основа сравнения — CHECK_BASE, по умолчанию origin/master.
import { spawnSync } from 'node:child_process'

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
    ...git(['diff', '--name-only', base]),
    ...git(['ls-files', '--others', '--exclude-standard']),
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

pnpm(['lint'])
pnpm(['-r', ...packages, '--if-present', 'run', 'typecheck'])
pnpm(['-r', ...packages, '--if-present', 'run', 'test'])

if (everything || changed.some((file) => file.startsWith('apps/docs/'))) {
  pnpm(['docs:build'])
}
console.log('\ncheck:quick: зелёный')
