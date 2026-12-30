import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { bash, posix, tempDir } from './bash'

// Какие образы собирает release.yml: workflow берётся из master, а код — с тега, и у версий без
// озвучки (до 0.22.0) цели voice в Dockerfile нет. Скрипт шага — из самого workflow, выполняется здесь

const read = (path: string) =>
  readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8').replaceAll('\r\n', '\n')
const workflow = read('../../.github/workflows/release.yml')
const dockerfile = read('../Dockerfile')

/** Скрипт шага с этим id: строки блока run без отступа */
function stepScript(id: string) {
  const step = workflow.slice(workflow.indexOf(`      - id: ${id}\n`))
  const lines = step.slice(step.indexOf('        run: |\n') + 15).split('\n')
  const end = lines.findIndex((line) => line !== '' && !line.startsWith('          '))
  return lines
    .slice(0, end)
    .map((line) => line.slice(10))
    .join('\n')
}

function targets(text: string) {
  const root = tempDir()
  mkdirSync(join(root, 'deploy'))
  writeFileSync(join(root, 'deploy', 'Dockerfile'), text)
  const output = join(root, 'output')
  writeFileSync(output, '')
  // Как в GitHub Actions: bash -e, шаг с ошибкой останавливает выпуск
  const run = spawnSync(bash, ['-e', '-o', 'pipefail', '-c', stepScript('targets')], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, GITHUB_OUTPUT: posix(output) },
  })
  return { status: run.status, output: readFileSync(output, 'utf8').trim() }
}

describe('образы выпуска', () => {
  it('собираются цели, которые есть в Dockerfile тега', () => {
    expect(targets(dockerfile)).toEqual({ status: 0, output: 'targets=["api","web","voice"]' })
    // Dockerfile 0.19.1 и 0.21.0: те же api и web, без озвучки
    const before = dockerfile.slice(0, dockerfile.indexOf('AS voice-runtime'))
    expect(targets(before.slice(0, before.lastIndexOf('\nFROM ') + 1))).toEqual({
      status: 0,
      output: 'targets=["api","web"]',
    })
    expect(workflow).toContain(`target: \${{ fromJSON(needs.check.outputs.targets) }}`)
  })

  it('нет api или web — выпуск останавливается, а не собирает что нашлось', () => {
    const run = targets('FROM node:24 AS api\nFROM node:24 AS voice\n')
    expect(run.status).not.toBe(0)
    expect(run.output).toBe('')
  })

  it('ручная сборка из документации передаёт версию каждому образу, который её показывает', () => {
    const docs = read('../../apps/docs/src/content/docs/dev/releases.md')
    const commands = docs.replaceAll('\\\n', ' ').match(/^docker build .*$/gm) ?? []
    expect(commands).toHaveLength(3)
    for (const command of commands) {
      if (command.includes('--target voice')) continue
      expect(command).toContain('--build-arg AVERRA_VERSION=')
    }
  })
})
