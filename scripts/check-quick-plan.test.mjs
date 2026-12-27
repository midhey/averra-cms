// Таблица «что поменял → что запускать локально» из dev/testing.md: запуск — pnpm test:scripts
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { adminSections, dependentsOf, planFor } from './check-quick-plan.mjs'

// Пакеты и связи — как в репозитории (dependencies и devDependencies с workspace:*)
const workspace = [
  {
    name: '@averra/admin',
    dir: 'apps/admin',
    deps: ['@averra/blocks', '@averra/schema', '@averra/tokens', '@averra/ui', '@averra/api'],
  },
  {
    name: '@averra/api',
    dir: 'apps/api',
    deps: ['@averra/blocks', '@averra/schema', '@averra/tokens'],
  },
  { name: '@averra/docs', dir: 'apps/docs', deps: [], test: false },
  { name: '@averra/mcp', dir: 'apps/mcp', deps: ['@averra/schema', '@averra/api'] },
  {
    name: '@averra/renderer',
    dir: 'apps/renderer',
    deps: ['@averra/blocks', '@averra/schema', '@averra/tokens', '@averra/api'],
  },
  { name: '@averra/blocks', dir: 'packages/blocks', deps: ['@averra/schema'] },
  { name: '@averra/schema', dir: 'packages/schema', deps: [] },
  { name: '@averra/tokens', dir: 'packages/tokens', deps: ['@averra/schema'] },
  { name: '@averra/ui', dir: 'packages/ui', deps: [] },
  {
    name: '@averra/example-le-english',
    dir: 'examples/le-english',
    deps: ['@averra/api', '@averra/blocks', '@averra/schema'],
  },
  { name: '@averra/e2e', dir: 'e2e', deps: ['@averra/api', '@averra/schema'], test: false },
  { name: '@averra/deploy', dir: 'deploy', deps: ['@averra/schema'] },
].map((pkg) => ({ test: true, typecheck: true, ...pkg }))

const plan = (changed, options) => planFor(changed, workspace, options)
const tests = (result) => Object.fromEntries(result.tests)

describe('planFor', () => {
  it('только стили: линтер и стилевые проверки @averra/ui, без typecheck и тестов', () => {
    const result = plan([
      'apps/admin/src/ui/Button.module.scss',
      'apps/admin/src/screens/PagesScreen.module.scss',
    ])
    assert.equal(result.styleOnly, true)
    assert.equal(result.styleGuards, true)
    assert.equal(result.learnCss, false)
    assert.deepEqual(result.typecheck, [])
    assert.deepEqual(tests(result), {})
    assert.equal(result.smoke, false)
    assert.deepEqual(result.lookAt, [
      'apps/admin/src/ui/Button.module.scss',
      'apps/admin/src/screens/PagesScreen.module.scss',
    ])
  })

  it('CSS блоков: тесты папки блока и theme-roles.test.ts рендерера, режим «только стили»', () => {
    const result = plan(['packages/blocks/src/header/SiteHeader.module.css'])
    assert.equal(result.styleOnly, true)
    assert.deepEqual(result.typecheck, [])
    assert.deepEqual(tests(result), {
      '@averra/blocks': ['src/header/'],
      '@averra/renderer': ['src/lib/theme-roles.test.ts'],
    })
    assert.equal(result.smoke, false)
    // base.css читают тесты behaviors и custom: все тесты блоков
    assert.deepEqual(tests(plan(['packages/blocks/src/base.css'])), {
      '@averra/blocks': 'all',
      '@averra/renderer': ['src/lib/theme-roles.test.ts'],
    })
  })

  it('стили темы админки: site-theme.test.ts, без остальных тестов админки', () => {
    const result = plan(['apps/admin/src/theme/_site-theme.scss'])
    assert.equal(result.styleOnly, true)
    assert.deepEqual(result.typecheck, [])
    assert.deepEqual(tests(result), { '@averra/admin': ['src/theme/site-theme.test.ts'] })
    assert.equal(result.smoke, false)
    assert.deepEqual(tests(plan(['apps/admin/src/theme/ThemeParts.module.scss'])), {
      '@averra/admin': ['src/theme/site-theme.test.ts'],
    })
  })

  it('исходники CSS справочника просят пересобрать его', () => {
    for (const file of [
      'packages/ui/src/learn.scss',
      'packages/ui/src/learn-server.scss',
      'packages/ui/src/_learn-reference.scss',
      'apps/api/src/modules/leads/page.scss',
      'apps/api/src/modules/cabinet/page.scss',
      'apps/api/src/modules/search/page.scss',
      'apps/api/src/modules/learn/payment-page.scss',
      'apps/api/src/modules/shared/_message-page.scss',
      'packages/ui/src/foundation/_index.scss',
      'packages/ui/src/foundation/config/_index.scss',
      'packages/ui/src/foundation/tokens/_semantic.scss',
      'packages/ui/src/foundation/tools/_mixins.scss',
      'packages/ui/src/foundation/base/_global.scss',
      'packages/ui/src/foundation/utilities/_accessibility.scss',
      'packages/ui/src/themes/_learn.scss',
      'packages/ui/src/components/_index.scss',
      'packages/ui/src/components/_paper.scss',
      'packages/blocks/src/ui/LogoText.module.css',
      'packages/blocks/src/ui/Button.module.css',
      'packages/blocks/src/ui/TextLink.module.css',
      'packages/blocks/src/breadcrumbs/Breadcrumbs.module.css',
    ]) {
      const result = plan([file])
      assert.equal(result.learnCss, true, file)
      assert.equal(result.styleOnly, true, file)
    }
    for (const file of [
      'packages/ui/src/themes/_site.scss',
      'packages/ui/src/foundation/base/_reset.scss',
      'packages/ui/src/foundation/utilities/_layout.scss',
      'packages/blocks/src/ui/Section.module.css',
      'apps/admin/src/ui/Button.module.scss',
    ]) {
      assert.equal(plan([file]).learnCss, false, file)
    }
  })

  it('стили вместе с кодом — уже не режим «только стили»', () => {
    const result = plan([
      'apps/admin/src/pages/Pages.module.scss',
      'apps/admin/src/pages/Pages.tsx',
    ])
    assert.equal(result.styleOnly, false)
    assert.equal(result.styleGuards, true)
    assert.deepEqual(tests(result), {
      '@averra/admin': [
        'src/pages/',
        'src/editor/',
        'src/footer/',
        'src/header/',
        'src/learn/',
        'src/publish/',
        'src/record-types/',
        'src/records/',
        'src/screens/',
        'src/status/',
      ],
    })
  })

  it('схема: typecheck всех зависимых, тесты только схемы и fleet.test.ts', () => {
    const result = plan(['packages/schema/src/page.ts'])
    assert.deepEqual(result.typecheck, [
      '@averra/admin',
      '@averra/api',
      '@averra/blocks',
      '@averra/deploy',
      '@averra/e2e',
      '@averra/example-le-english',
      '@averra/mcp',
      '@averra/renderer',
      '@averra/schema',
      '@averra/tokens',
    ])
    assert.deepEqual(tests(result), {
      '@averra/schema': 'all',
      '@averra/deploy': ['tests/fleet.test.ts'],
    })
  })

  it('--deep возвращает тесты зависимых, но deploy и тогда по файлам', () => {
    const result = plan(['packages/schema/src/page.ts'], { deep: true })
    assert.equal(result.tests.get('@averra/api'), 'all')
    assert.equal(result.tests.get('@averra/admin'), 'all')
    assert.equal(result.tests.get('@averra/example-le-english'), 'all')
    assert.deepEqual(result.tests.get('@averra/deploy'), ['tests/fleet.test.ts'])
    // У e2e и docs нет Vitest-тестов
    assert.equal(result.tests.has('@averra/e2e'), false)
  })

  it('модуль API: typecheck api и зависимых (включая e2e), тесты модуля, @smoke', () => {
    const result = plan(['apps/api/src/modules/sites/routes.ts'])
    assert.deepEqual(result.typecheck, [
      '@averra/admin',
      '@averra/api',
      '@averra/e2e',
      '@averra/example-le-english',
      '@averra/mcp',
      '@averra/renderer',
    ])
    assert.deepEqual(tests(result), { '@averra/api': ['src/modules/sites/'] })
    assert.equal(result.smoke, true)
  })

  it('общие файлы API — все его тесты: раздел только src/modules/<модуль>', () => {
    for (const file of [
      'apps/api/src/app.ts',
      'apps/api/src/testing.ts',
      'apps/api/src/config.ts',
      'apps/api/src/auth/middleware.ts',
      'apps/api/src/db/client.ts',
      'apps/api/src/mail/queue.ts',
      'apps/api/src/publish/queue.ts',
      'apps/api/src/notifications/deps.ts',
      'apps/api/src/cli/common.ts',
      'apps/api/src/modules/index.ts',
      'apps/api/src/modules/shared/media-library.ts',
      'apps/api/package.json',
    ]) {
      assert.equal(plan([file]).tests.get('@averra/api'), 'all', file)
    }
  })

  it('миграции — тесты src/db и typecheck зависимых', () => {
    for (const file of [
      'apps/api/drizzle/0045_new.sql',
      'apps/api/src/db/schema.ts',
      'apps/api/src/db/schema/leads.ts',
    ]) {
      const result = plan([file])
      assert.deepEqual(tests(result), { '@averra/api': ['src/db/'] }, file)
      assert.ok(result.typecheck.includes('@averra/e2e'), file)
    }
  })

  it('админка: тесты раздела и его импортёров; api.ts, main.tsx, router.tsx — все', () => {
    const section = plan(['apps/admin/src/learn-app/Lesson.tsx'])
    assert.deepEqual(tests(section), {
      '@averra/admin': ['src/learn-app/', 'src/learn/', 'src/editor/', 'src/screens/'],
    })
    assert.deepEqual(section.typecheck, ['@averra/admin'])
    assert.deepEqual(section.lookAt, ['apps/admin/src/learn-app/Lesson.tsx'])
    assert.equal(section.smoke, true)
    for (const file of [
      'apps/admin/src/api.ts',
      'apps/admin/src/main.tsx',
      'apps/admin/src/router.tsx',
    ]) {
      assert.equal(plan([file]).tests.get('@averra/admin'), 'all', file)
    }
    assert.deepEqual(plan(['apps/admin/src/screens/LeadsScreen.tsx']).tests.get('@averra/admin'), [
      'src/screens/',
    ])
  })

  it('общие папки админки — все её тесты', () => {
    for (const file of [
      'apps/admin/src/ui/Button.tsx',
      'apps/admin/src/test/render-with-router.tsx',
      'apps/admin/src/format/plural.ts',
      'apps/admin/src/forms/use-form.ts',
      'apps/admin/src/styles/global-style.ts',
      'apps/admin/src/theme/admin-theme.ts',
      'apps/admin/src/editor/Editor.tsx',
      'apps/admin/src/media/MediaPicker.tsx',
      'apps/admin/src/seo/seo-fields.ts',
      'apps/admin/src/brand-new/Thing.tsx',
    ]) {
      assert.equal(plan([file]).tests.get('@averra/admin'), 'all', file)
    }
  })

  it('изменённый тест — только он сам и typecheck своего пакета', () => {
    const result = plan(['apps/api/src/modules/leads/leads.test.ts'])
    assert.deepEqual(result.typecheck, ['@averra/api'])
    assert.deepEqual(tests(result), { '@averra/api': ['src/modules/leads/leads.test.ts'] })
    assert.equal(result.smoke, false)
  })

  it('удалённый тест запускать нечего', () => {
    const result = plan(['apps/api/src/modules/leads/old.test.ts'], { exists: () => false })
    assert.deepEqual(tests(result), {})
    assert.deepEqual(result.typecheck, ['@averra/api'])
  })

  it('renderer: astro check, все его тесты, @smoke и проверка глазами', () => {
    const result = plan(['apps/renderer/src/pages/[...slug].astro'])
    assert.deepEqual(tests(result), { '@averra/renderer': 'all' })
    assert.deepEqual(result.typecheck, ['@averra/renderer'])
    assert.equal(result.smoke, true)
    assert.equal(result.lookAt.length, 1)
  })

  it('e2e: typecheck и список изменённых сценариев; помощники — @smoke', () => {
    const spec = plan(['e2e/tests/editor.spec.ts'])
    assert.deepEqual(spec.typecheck, ['@averra/e2e'])
    assert.deepEqual(spec.e2eSpecs, ['tests/editor.spec.ts'])
    assert.deepEqual(tests(spec), {})
    assert.equal(spec.smoke, false)
    assert.equal(plan(['e2e/tests/fixtures.ts']).smoke, true)
  })

  it('только документация: astro check и сборка docs', () => {
    const result = plan(['apps/docs/src/content/docs/dev/testing.md'])
    assert.equal(result.docs, true)
    assert.deepEqual(result.typecheck, ['@averra/docs'])
    assert.deepEqual(tests(result), {})
    assert.equal(result.styleOnly, false)
  })

  it('deploy: тесты по файлу', () => {
    const cases = [
      ['deploy/install.sh', ['tests/install.test.ts', 'tests/averra-external-db.test.ts']],
      ['deploy/compose.external.yaml', ['tests/install.test.ts']],
      ['deploy/Dockerfile', ['tests/install.test.ts']],
      ['deploy/averra.sh', ['tests/averra-', 'tests/install.test.ts']],
      ['deploy/src/fleet.ts', ['tests/fleet.test.ts']],
      ['deploy/servers.example.txt', ['tests/fleet.test.ts']],
      ['deploy/tests/averra-backup.test.ts', ['tests/averra-backup.test.ts']],
      ['deploy/tests/fake-docker.sh', 'all'],
      ['deploy/package.json', 'all'],
    ]
    for (const [file, expected] of cases) {
      const result = plan([file])
      assert.deepEqual(result.tests.get('@averra/deploy'), expected, file)
      assert.deepEqual(result.typecheck, ['@averra/deploy'], file)
    }
  })

  it('deploy: удалённый файл теста не попадает в фильтры', () => {
    const result = plan(['deploy/tests/averra-old.test.ts'], { exists: () => false })
    assert.equal(result.tests.has('@averra/deploy'), false)
  })

  it('lockfile без --full: typecheck всех, тесты — только по остальным файлам', () => {
    const result = plan(['pnpm-lock.yaml', 'packages/tokens/src/index.ts'])
    assert.equal(result.deps, true)
    assert.equal(result.full, false)
    assert.equal(result.typecheckAll, true)
    assert.equal(result.typecheck.length, workspace.length)
    assert.deepEqual(tests(result), { '@averra/tokens': 'all' })
    assert.equal(result.notes.length, 1)
  })

  it('lockfile с --full: полный набор', () => {
    const result = plan(['pnpm-workspace.yaml'], { full: true })
    assert.equal(result.full, true)
    assert.equal(result.docs, true)
    assert.equal(result.scriptsTests, true)
    assert.equal(result.tests.get('@averra/deploy'), 'all')
    assert.equal(result.tests.get('@averra/api'), 'all')
    assert.equal(result.tests.has('@averra/docs'), false)
  })

  it('корневой tsconfig — typecheck всех без тестов', () => {
    const result = plan(['tsconfig.base.json'])
    assert.equal(result.typecheck.length, workspace.length)
    assert.deepEqual(tests(result), {})
  })

  it('настройки линтеров, текст и workflow — только линтер', () => {
    const result = plan([
      'biome.json',
      'stylelint.config.mjs',
      'README.md',
      'packages/ui/README.md',
    ])
    assert.deepEqual(result.typecheck, [])
    assert.deepEqual(tests(result), {})
    assert.deepEqual(result.lintOnly, [
      'biome.json',
      'stylelint.config.mjs',
      'README.md',
      'packages/ui/README.md',
    ])
    assert.equal(plan(['.github/workflows/ci.yml']).notes.length, 1)
  })

  it('скрипты корня и корневой package.json — тесты scripts/', () => {
    assert.equal(plan(['scripts/check-quick.mjs']).scriptsTests, true)
    assert.equal(plan(['package.json']).scriptsTests, true)
    assert.equal(plan(['apps/api/package.json']).scriptsTests, false)
  })

  it('код и тесты админки — тоже: новый импорт между папками меняет таблицу разделов', () => {
    assert.equal(plan(['apps/admin/src/header/header-format.ts']).scriptsTests, true)
    assert.equal(plan(['apps/admin/src/editor/Editor.test.tsx']).scriptsTests, true)
    assert.equal(plan(['apps/admin/src/pages/Pages.module.scss']).scriptsTests, false)
    assert.equal(plan(['apps/api/src/app.ts']).scriptsTests, false)
  })

  it('пакет без скрипта typecheck в список не попадает', () => {
    const noTypecheck = workspace.map((pkg) =>
      pkg.name === '@averra/e2e' ? { ...pkg, typecheck: false } : pkg,
    )
    const result = planFor(['apps/api/src/app.ts'], noTypecheck)
    assert.equal(result.typecheck.includes('@averra/e2e'), false)
  })
})

describe('adminSections', () => {
  // Таблицу сверяем с настоящими импортами: тест, который через любые файлы импортирует код
  // раздела, должен лежать в одной из папок его списка — иначе check:quick его пропустил бы
  it('каждый тест, который зависит от раздела, лежит в папках из таблицы', () => {
    const src = fileURLToPath(new URL('../apps/admin/src/', import.meta.url))
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => /\.tsx?$/.test(file))
    const known = new Set(files)
    const resolveImport = (from, spec) => {
      const path = posix.normalize(posix.join(posix.dirname(from), spec))
      const candidates = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map((end) => path + end)
      return candidates.find((candidate) => known.has(candidate))
    }
    /** @type {Map<string, Set<string>>} файл → кто его импортирует (и import() тоже) */
    const importers = new Map()
    for (const file of files) {
      const source = readFileSync(join(src, file), 'utf8')
      for (const [, spec] of source.matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) {
        const target = resolveImport(file, spec)
        if (!target) continue
        if (!importers.has(target)) importers.set(target, new Set())
        importers.get(target).add(file)
      }
    }
    const isTest = (file) => /\.test\.tsx?$/.test(file)
    const folderOf = (file) => (file.includes('/') ? file.split('/')[0] : '')
    for (const [section, folders] of adminSections) {
      const start = files.filter((file) => folderOf(file) === section && !isTest(file))
      assert.ok(start.length > 0, `в таблице раздел ${section}, а папки с кодом нет`)
      const seen = new Set(start)
      const queue = [...start]
      const missed = []
      while (queue.length > 0) {
        for (const importer of importers.get(queue.pop()) ?? []) {
          if (seen.has(importer)) continue
          seen.add(importer)
          if (!isTest(importer)) queue.push(importer)
          else if (!folders.includes(folderOf(importer))) missed.push(importer)
        }
      }
      assert.deepEqual(missed, [], section)
    }
  })
})

describe('dependentsOf', () => {
  it('собирает зависимых транзитивно', () => {
    assert.deepEqual([...dependentsOf(['@averra/tokens'], workspace)].sort(), [
      '@averra/admin',
      '@averra/api',
      '@averra/e2e',
      '@averra/example-le-english',
      '@averra/mcp',
      '@averra/renderer',
      '@averra/tokens',
    ])
    assert.deepEqual([...dependentsOf(['@averra/ui'], workspace)].sort(), [
      '@averra/admin',
      '@averra/ui',
    ])
  })
})
