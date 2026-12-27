import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// Границы модулей API: ядро не знает о Learn, а модули не зависят друг от друга по кругу. Правила и
// что делать, если тест упал, — «Границы модулей» в документации (dev/conventions.md)

/** Здесь система собирается: только эти файлы подключают Learn к остальному */
const ASSEMBLY = ['app.ts', 'index.ts', 'testing.ts', 'cli/learn-import.ts']

/** Связи ядра с Learn, которые оставлены нарочно. Новую — только с причиной */
const LEARN_EXCEPTIONS: Record<string, string> = {
  'modules/export/site-data.ts → modules/learn/settings':
    'выгрузка отдаёт настройки сайта целиком, а оформление кабинета лежит в них же (sites.settings)',
  'modules/export/site-template.ts → modules/learn/settings':
    'шаблон сайта переносит то же оформление и проверяет его картинки; таблиц Learn не читает',
  'voice/client.ts → modules/learn/audio-server':
    'клиент контейнера озвучки: он нужен только Learn и реализует его интерфейс VoiceHost',
}

type Import = {
  from: string
  /** Файл от src без расширения */
  to: string
  /** Имена из фигурных скобок; '*' — всё сразу */
  names: string[]
}

const src = fileURLToPath(new URL('..', import.meta.url))

const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))

/** Все импорты файла, в том числе только типов, повторный экспорт, import() и import('…').Тип */
function importsOf(from: string, text = readFileSync(join(src, from), 'utf8')): Import[] {
  const found: Import[] = []
  const add = (specifier: ts.Node | undefined, names: string[]) => {
    if (!specifier || !ts.isStringLiteralLike(specifier) || !specifier.text.startsWith('.')) return
    const path = posix.join(posix.dirname(from), specifier.text)
    found.push({ from, to: path.replace(/(\/index)?(\.[jt]s)?$/, ''), names })
  }
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node)) {
      const bindings = node.importClause?.namedBindings
      add(
        node.moduleSpecifier,
        bindings && ts.isNamedImports(bindings)
          ? bindings.elements.map((item) => (item.propertyName ?? item.name).text)
          : ['*'],
      )
    } else if (ts.isExportDeclaration(node)) {
      add(
        node.moduleSpecifier,
        node.exportClause && ts.isNamedExports(node.exportClause)
          ? node.exportClause.elements.map((item) => (item.propertyName ?? item.name).text)
          : ['*'],
      )
    } else if (ts.isImportTypeNode(node)) {
      add(ts.isLiteralTypeNode(node.argument) ? node.argument.literal : undefined, ['*'])
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      add(node.arguments[0], ['*'])
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(from, text, ts.ScriptTarget.Latest))
  return found
}

// Импорт index.ts приходит без хвоста: путь может кончаться на имени модуля
const isLearn = (path: string) =>
  /^modules\/learn(\/|$)/.test(path) || path.startsWith('db/schema/learn-')

/** Таблицы Learn: всё, что объявляют файлы db/schema/learn-* */
const learnTables = new Set(
  files
    .filter((file) => file.startsWith('db/schema/learn-'))
    .flatMap((file) =>
      [...readFileSync(join(src, file), 'utf8').matchAll(/^export const (\w+)/gm)].map(
        ([, name = '']) => name,
      ),
    ),
)

/** Связи ядра с Learn: импорт его модулей или его таблиц, хотя бы и из общего db/schema */
function learnLinks(imports: Import[]) {
  const links = imports
    .filter(({ from }) => !isLearn(from) && !ASSEMBLY.includes(from) && from !== 'db/schema.ts')
    .flatMap(({ from, to, names }) => {
      if (isLearn(to)) return [`${from} → ${to}`]
      if (to !== 'db/schema') return []
      return names
        .filter((name) => name === '*' || learnTables.has(name))
        .map((name) => `${from} → ${to}: ${name}`)
    })
  return [...new Set(links)].sort()
}

const moduleOf = (path: string) => /^modules\/([^/]+)(?:\/|$)/.exec(path)?.[1]

/** Связи между модулями, лежащие на круге: из второго модуля можно вернуться в первый */
function cyclicLinks(imports: Import[]) {
  const graph = new Map<string, Set<string>>()
  for (const { from, to } of imports) {
    const [a, b] = [moduleOf(from), moduleOf(to)]
    if (a && b && a !== b) graph.set(a, (graph.get(a) ?? new Set()).add(b))
  }
  const reaches = (start: string, goal: string) => {
    const seen = new Set([start])
    for (const name of seen) for (const next of graph.get(name) ?? []) seen.add(next)
    return seen.has(goal)
  }
  return [...graph]
    .flatMap(([a, targets]) => [...targets].filter((b) => reaches(b, a)).map((b) => `${a} → ${b}`))
    .sort()
}

/** Связи общего места с модулями: общее ни от кого не зависит */
const sharedLinks = (imports: Import[]) =>
  imports.flatMap(({ from, to }) => {
    const target = moduleOf(to)
    return moduleOf(from) === 'shared' && target && target !== 'shared' ? [`${from} → ${to}`] : []
  })

describe('границы модулей', () => {
  const imports = files.flatMap((file) => importsOf(file))

  it('ядро не импортирует Learn и его таблицы: их подключает сборка', () => {
    expect(learnLinks(imports)).toEqual(Object.keys(LEARN_EXCEPTIONS).sort())
  })

  // Круг не разрешают, а разрывают: общую функцию — в modules/shared, или её передаёт сборка (app.ts)
  it('кругов между модулями нет', () => {
    expect(cyclicLinks(imports)).toEqual([])
  })

  // Иначе общее место само стало бы частью круга, стоит модулям начать друг друга звать через него
  it('modules/shared не импортирует другие модули', () => {
    expect(sharedLinks(imports)).toEqual([])
  })
})

// Проверка, которая ничего не находит, выглядит как порядок: правила пробуем и на нарушениях
describe('сама проверка', () => {
  const core = 'modules/theme/repo.ts'

  it('видит Learn в импорте типа, повторном экспорте, import() и общем входе таблиц', () => {
    const links = learnLinks(
      importsOf(
        core,
        `import type { A } from '../learn/repo'
         export { b } from '../learn/settings'
         const c = () => import('../learn/landing')
         type D = import('../learn/import').D
         import { learnCourses as courses, sites } from '../../db/schema'
         import * as tables from '../../db/schema'
         import { learnAudio } from '../../db/schema/learn-audio'`,
      ),
    )
    expect(links).toEqual([
      `${core} → db/schema/learn-audio`,
      `${core} → db/schema: *`,
      `${core} → db/schema: learnCourses`,
      `${core} → modules/learn/import`,
      `${core} → modules/learn/landing`,
      `${core} → modules/learn/repo`,
      `${core} → modules/learn/settings`,
    ])
  })

  it('находит круг через третий модуль и не трогает связи вне круга', () => {
    const links = cyclicLinks([
      ...importsOf('modules/a/x.ts', `import '../b/x'; import '../d/x'`),
      ...importsOf('modules/b/x.ts', `import type { C } from '../c/x'`),
      ...importsOf('modules/c/x.ts', `import { a } from '../a/x'`),
    ])
    expect(links).toEqual(['a → b', 'b → c', 'c → a'])
  })

  it('находит модуль, который импортирует общее место', () => {
    const file = 'modules/shared/x.ts'
    const links = sharedLinks(
      importsOf(file, `import '../pages/x'; import './y'; import '../../db'`),
    )
    expect(links).toEqual([`${file} → modules/pages/x`])
  })

  it('видит модуль, подключённый целиком через его index.ts', () => {
    const learn = importsOf(
      core,
      `import { a } from '../learn'; import { b } from '../learn/index'`,
    )
    expect(learnLinks(learn)).toEqual([`${core} → modules/learn`])
    const links = cyclicLinks([
      ...importsOf('modules/a/index.ts', `export { b } from '../b'`),
      ...importsOf('modules/b/index.ts', `import { a } from '../a/index'`),
    ])
    expect(links).toEqual(['a → b', 'b → a'])
  })
})
