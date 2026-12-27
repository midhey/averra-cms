import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  INSTALLATION_LINK,
  installationLinkTarget,
  installationNotFoundPage,
  installationSearch,
  linkInstallationSite,
} from './installation-link'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function publishDir() {
  const dir = await mkdtemp(join(tmpdir(), 'averra-main-link-'))
  dirs.push(dir)
  return dir
}

const first = '11111111-1111-4111-8111-111111111111'
const second = '22222222-2222-4222-8222-222222222222'

describe('ссылка main на сайт установки', () => {
  it('ставится на папку сайта, даже если сайт ещё не собирали', async () => {
    const dir = await publishDir()
    expect(await installationLinkTarget(dir)).toBeUndefined()
    expect(await linkInstallationSite(dir, first)).toBe(true)
    expect(await installationLinkTarget(dir)).toBe(first)
    // Через ссылку видно то, что сборка положит в папку сайта, — так её видит Caddy
    await writeFile(join(dir, first, 'marker.txt'), 'первый')
    expect(await readFile(join(dir, INSTALLATION_LINK, 'marker.txt'), 'utf8')).toBe('первый')
  })

  it('на тот же сайт повторно не переставляется, на другой — переставляется', async () => {
    const dir = await publishDir()
    await linkInstallationSite(dir, first)
    expect(await linkInstallationSite(dir, first)).toBe(false)

    // Восстановили бэкап, где у сайта другой id: ссылка уходит на него
    expect(await linkInstallationSite(dir, second)).toBe(true)
    expect(await installationLinkTarget(dir)).toBe(second)
    await writeFile(join(dir, second, 'marker.txt'), 'второй')
    expect(await readFile(join(dir, INSTALLATION_LINK, 'marker.txt'), 'utf8')).toBe('второй')
  })
})

describe('поиск текущей версии сайта', () => {
  it('рамка, CSP и указатель — из одного релиза; без рамки или сборки — ничего', async () => {
    const dir = await publishDir()
    const source = installationSearch(dir)
    expect(await source()).toBeUndefined()
    await linkInstallationSite(dir, first)
    expect(await source()).toBeUndefined()

    const release = async (name: string) => {
      const path = join(dir, first, 'releases', name)
      await mkdir(join(path, '_averra', 'search'), { recursive: true })
      await rm(join(dir, first, 'current'), { recursive: true, force: true })
      await symlink(path, join(dir, first, 'current'), 'junction')
      return path
    }
    const old = await release('old')
    const withoutFrame = await source()
    expect(await withoutFrame?.read()).toBeUndefined()
    await writeFile(join(old, '_averra', 'search', 'index.html'), 'рамка')
    await writeFile(join(old, '_averra', 'search.json'), '{}')
    await writeFile(join(old, '_averra', 'csp.txt'), "default-src 'self'\n")
    const before = await source()

    // Опубликовали новую версию между запросом версии и чтением файлов
    await release('new')
    expect(await before?.read()).toEqual({ frame: 'рамка', csp: "default-src 'self'", index: '{}' })
    expect((await source())?.version).not.toBe(before?.version)
  })
})

describe('страница 404 текущей версии сайта', () => {
  it('отдаётся с CSP той же версии; без csp.txt — без строки, без 404.html — ничего', async () => {
    const dir = await publishDir()
    await linkInstallationSite(dir, first)
    const page = installationNotFoundPage(dir)
    expect(await page()).toBeUndefined()

    const current = join(dir, first, 'current')
    await mkdir(join(current, '_averra'), { recursive: true })
    await writeFile(join(current, '404.html'), '<!doctype html><title>Нет</title>')
    expect(await page()).toEqual({ html: '<!doctype html><title>Нет</title>', csp: undefined })

    await writeFile(join(current, '_averra', 'csp.txt'), "default-src 'self'\n")
    expect(await page()).toEqual({
      html: '<!doctype html><title>Нет</title>',
      csp: "default-src 'self'",
    })
  })
})
