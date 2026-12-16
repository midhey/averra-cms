// Таблица «что поменял → что запускать локально» из dev/testing.md: запуск — node --test scripts/
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { dependentsOf, planFor } from './check-quick-plan.mjs'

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
      'packages/blocks/src/hero.module.css',
    ])
    assert.equal(result.styleOnly, true)
    assert.equal(result.styleGuards, true)
    assert.equal(result.learnCss, false)
    assert.deepEqual(result.typecheck, [])
    assert.deepEqual(tests(result), {})
    assert.equal(result.smoke, false)
    assert.deepEqual(result.lookAt, [
      'apps/admin/src/ui/Button.module.scss',
      'packages/blocks/src/hero.module.css',
    ])
  })

  it('токены, темы и миксины просят пересобрать CSS справочника', () => {
    for (const file of [
      'packages/ui/src/foundation/tokens/_color.scss',
      'packages/ui/src/foundation/tools/_mixins.scss',
      'packages/ui/src/themes/_learn.scss',
      'packages/ui/src/learn.scss',
    ]) {
      const result = plan([file])
      assert.equal(result.learnCss, true, file)
      assert.equal(result.styleOnly, true, file)
    }
    assert.equal(plan(['packages/ui/src/components/_button.scss']).learnCss, false)
  })

  it('стили вместе с кодом — уже не режим «только стили»', () => {
    const result = plan([
      'apps/admin/src/pages/Pages.module.scss',
      'apps/admin/src/pages/Pages.tsx',
    ])
    assert.equal(result.styleOnly, false)
    assert.equal(result.styleGuards, true)
    assert.deepEqual(tests(result), { '@averra/admin': ['src/pages/'] })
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

  it('общие файлы API — все его тесты', () => {
    for (const file of [
      'apps/api/src/app.ts',
      'apps/api/src/testing.ts',
      'apps/api/src/config.ts',
      'apps/api/src/auth/middleware.ts',
      'apps/api/src/db/client.ts',
      'apps/api/package.json',
    ]) {
      assert.equal(plan([file]).tests.get('@averra/api'), 'all', file)
    }
    assert.deepEqual(plan(['apps/api/src/mail/queue.ts']).tests.get('@averra/api'), ['src/mail/'])
  })

  it('миграции — тесты src/db и typecheck зависимых', () => {
    for (const file of ['apps/api/drizzle/0045_new.sql', 'apps/api/src/db/schema.ts']) {
      const result = plan([file])
      assert.deepEqual(tests(result), { '@averra/api': ['src/db/'] }, file)
      assert.ok(result.typecheck.includes('@averra/e2e'), file)
    }
  })

  it('админка: тесты раздела; api.ts, main.tsx, router.tsx — все', () => {
    const section = plan(['apps/admin/src/learn-app/Lesson.tsx'])
    assert.deepEqual(tests(section), { '@averra/admin': ['src/learn-app/'] })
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

  it('пакет без скрипта typecheck в список не попадает', () => {
    const noTypecheck = workspace.map((pkg) =>
      pkg.name === '@averra/e2e' ? { ...pkg, typecheck: false } : pkg,
    )
    const result = planFor(['apps/api/src/app.ts'], noTypecheck)
    assert.equal(result.typecheck.includes('@averra/e2e'), false)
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
