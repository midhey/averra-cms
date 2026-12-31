import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RELEASE_MEDIA_FILE } from '@averra/schema'
import { afterEach, describe, expect, it } from 'vitest'
import { diskStorage } from '../media/disk-storage'
import { mediaKey } from '../media/storage'
import { BuildFailure } from './queue'
import { copyReferencedMedia, pruneUnusedAssets, referencedMedia } from './release-files'
import type { Render } from './renderer'
import { RELEASE_MARKER, releaseOutdated, staticSiteBuilder } from './site-builder'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function tempDir(prefix: string) {
  const dir = join(tmpdir(), `cms-${prefix}-${randomUUID()}`)
  dirs.push(dir)
  await mkdir(dir, { recursive: true })
  return dir
}

const siteId = 'd0000000-0000-4000-8000-000000000001'
const mediaId = 'a1111111-1111-4111-8111-111111111111'
const svgId = 'b2222222-2222-4222-8222-222222222222'

/** Страница, как её собирает рендерер с CMS_LINKS=relative: картинка и стили от корня сайта */
const pageHtml = (title: string) => `<!doctype html><html><head>
<link rel="stylesheet" href="/_astro/page.ABC123.css"></head><body><h1>${title}</h1>
<picture><source type="image/avif" srcset="/media/${mediaId}/480.avif 480w, /media/${mediaId}/960.avif 960w">
<img src="/media/${mediaId}/960.jpg" alt=""></picture>
<form method="post" action="/api/forms/${siteId}/index/lead"></form></body></html>`

/** Список картинок снимка, как его кладёт рендерер */
async function writeMediaIds(outDir: string, ids: string[]) {
  await mkdir(join(outDir, '_averra'), { recursive: true })
  await writeFile(join(outDir, RELEASE_MEDIA_FILE), JSON.stringify(ids))
}

/**
 * Рендерер-подделка: кладёт то же, что Astro, — страницу, страницу 404, CSS со шрифтом и лишний
 * бандл React
 */
const fakeRender =
  (title = 'Главная', calls: string[] = []): Render =>
  async ({ siteId: id, outDir }) => {
    calls.push(id)
    await mkdir(join(outDir, '_astro'), { recursive: true })
    await writeFile(join(outDir, 'index.html'), pageHtml(title))
    await writeFile(join(outDir, '404.html'), pageHtml('Страница не найдена'))
    await writeFile(join(outDir, '_astro', 'page.ABC123.css'), 'body{font:url(./font.XYZ.woff2)}')
    await writeFile(join(outDir, '_astro', 'font.XYZ.woff2'), 'шрифт')
    await writeFile(join(outDir, '_astro', 'client.DEF456.js'), 'react'.repeat(1000))
    await writeMediaIds(outDir, [mediaId])
    return { peakRssBytes: 300 * 2 ** 20 }
  }

/** Картинки опубликованных страниц: та, что стоит в блоке страницы */
const published: ReadonlySet<string> = new Set([mediaId])

async function storageWithImage() {
  const storage = diskStorage(await tempDir('media'))
  for (const file of ['480.avif', '960.avif', '960.jpg', 'original.jpg']) {
    await storage.put(mediaKey(siteId, mediaId, file), new TextEncoder().encode(file))
  }
  return storage
}

describe('файлы релиза', () => {
  it('карточка, иконки и HTML берутся из одного снимка даже при смене адреса во время сборки', async () => {
    const storage = await storageWithImage()
    const publishDir = await tempDir('publish')
    const background = '#ffffff'
    const first = { slug: 'uslugi/remont', title: 'Ремонт', icon: mediaId, background }
    const second = {
      slug: 'catalog/remont',
      title: 'Новый ремонт',
      icon: svgId,
      background: '#121212',
    }
    let current = first
    const build = staticSiteBuilder({
      publishDir,
      keepReleases: 2,
      storage,
      render: async ({ outDir }) => {
        const { slug, title, icon, background } = current
        current = second
        await mkdir(join(outDir, '_averra'), { recursive: true })
        await writeFile(join(outDir, 'index.html'), title)
        await writeFile(
          join(outDir, RELEASE_MEDIA_FILE),
          JSON.stringify({
            ids: [icon],
            icon: { mediaId: icon, background },
            cards: [
              {
                slug,
                card: {
                  title,
                  siteName: 'Услуги',
                  domain: 'example.ru',
                  colors: { background, text: '#112233', muted: '#777777', accent: '#ff8800' },
                },
              },
            ],
          }),
        )
        return {}
      },
      images: {
        card: async ({ title }) => new TextEncoder().encode(title),
        icon: async ({ mediaId, background }) =>
          new TextEncoder().encode(`${mediaId} ${background}`),
      },
    })
    for (const snapshot of [first, second]) {
      const { release } = await build(siteId, new AbortController().signal)
      const dir = join(publishDir, siteId, 'releases', release)
      expect(await readFile(join(dir, 'index.html'), 'utf8')).toBe(snapshot.title)
      expect(await readFile(join(dir, 'og', `${snapshot.slug}.png`), 'utf8')).toBe(snapshot.title)
      for (const file of ['favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']) {
        expect(await readFile(join(dir, file), 'utf8')).toBe(
          `${snapshot.icon} ${snapshot.background}`,
        )
      }
      await expect(stat(join(dir, RELEASE_MEDIA_FILE))).rejects.toMatchObject({ code: 'ENOENT' })
    }
  })

  it('находит файлы картинок в srcset и src, без повторов и без оригинала', () => {
    const html = `${pageHtml('x')}<img src="/media/${mediaId}/original.jpg"><img src="/media/${mediaId}/960.jpg"><img src="https://site.ru/media/${svgId}/image.svg">`
    expect(referencedMedia(html)).toEqual([
      { mediaId, file: '480.avif' },
      { mediaId, file: '960.avif' },
      { mediaId, file: '960.jpg' },
      { mediaId: svgId, file: 'image.svg' },
    ])
  })

  it('кладёт в релиз только упомянутые картинки, а из прежнего релиза связывает их жёсткой ссылкой', async () => {
    const storage = await storageWithImage()
    const previous = await tempDir('prev')
    await writeFile(join(previous, 'index.html'), pageHtml('старая'))
    await copyReferencedMedia({ outDir: previous, siteId, storage, mediaIds: published })
    expect((await readdir(join(previous, 'media', mediaId))).sort()).toEqual([
      '480.avif',
      '960.avif',
      '960.jpg',
    ])

    const next = await tempDir('next')
    await writeFile(join(next, 'index.html'), pageHtml('новая'))
    await copyReferencedMedia({
      outDir: next,
      siteId,
      storage,
      mediaIds: published,
      previousDir: previous,
    })
    const file = join(next, 'media', mediaId, '960.jpg')
    expect(await readFile(file, 'utf8')).toBe('960.jpg')
    // Тот же файл на диске, а не копия: одна запись, две ссылки
    expect((await stat(file)).nlink).toBe(2)
  })

  it('страниц больше, чем читается разом: картинки и бандлы находятся на всех', async () => {
    const outDir = await tempDir('many')
    await mkdir(join(outDir, '_astro'))
    const extra = 'b2222222-2222-4222-8222-222222222222'
    const storage = await storageWithImage()
    await storage.put(mediaKey(siteId, extra, '960.jpg'), new TextEncoder().encode('последняя'))
    for (let index = 0; index < 20; index += 1) {
      const last = index === 19 ? `<img src="/media/${extra}/960.jpg">` : ''
      await writeFile(
        join(outDir, `p${index}.html`),
        `<link href="/_astro/p${index}.css">${last}<img src="/media/${mediaId}/960.jpg">`,
      )
      await writeFile(join(outDir, '_astro', `p${index}.css`), '')
    }
    await writeFile(join(outDir, '_astro', 'lishniy.css'), '')
    const mediaIds = new Set([mediaId, extra])
    expect(await copyReferencedMedia({ outDir, siteId, storage, mediaIds })).toBe(2)
    expect(await pruneUnusedAssets(outDir)).toEqual(['lishniy.css'])
  })

  it('кладёт фото, которое есть только в указателе поиска', async () => {
    const storage = await storageWithImage()
    const outDir = await tempDir('search')
    await mkdir(join(outDir, '_averra'))
    await writeFile(join(outDir, 'index.html'), '<p>Без картинок</p>')
    await writeFile(
      join(outDir, '_averra', 'search.json'),
      JSON.stringify({ entries: [{ photo: { url: `/media/${mediaId}/960.jpg` } }] }),
    )
    await copyReferencedMedia({ outDir, siteId, storage, mediaIds: published })
    expect(await readdir(join(outDir, 'media', mediaId))).toEqual(['960.jpg'])
  })

  it('картинки берутся из снимка, по которому собраны страницы, а не из нынешних', async () => {
    const publishDir = await tempDir('swap')
    const storage = await storageWithImage()
    // Картинку заменили и после этого снимка, и пока сборка шла: B уже нигде не опубликована
    const middle = 'c3333333-3333-4333-8333-333333333333'
    await storage.put(mediaKey(siteId, middle, '960.jpg'), new TextEncoder().encode('B'))
    const build = staticSiteBuilder({
      publishDir,
      keepReleases: 2,
      storage,
      render: async ({ outDir }) => {
        await writeFile(join(outDir, 'index.html'), `<img src="/media/${middle}/960.jpg">`)
        await writeMediaIds(outDir, [middle])
        return {}
      },
    })
    const { release } = await build(siteId, new AbortController().signal)
    const dir = join(publishDir, siteId, 'releases', release ?? '')
    expect(await readdir(join(dir, 'media'))).toEqual([middle])
    // Служебный список на сайт не выкладывается
    expect(await readdir(join(dir, '_averra'))).toEqual(['format.txt'])
  })

  it('нет файла в медиатеке — ошибка, а не сайт без картинки', async () => {
    const outDir = await tempDir('out')
    await writeFile(join(outDir, 'index.html'), pageHtml('x'))
    await expect(
      copyReferencedMedia({
        outDir,
        siteId,
        storage: diskStorage(await tempDir('empty')),
        mediaIds: published,
      }),
    ).rejects.toThrow(`нет файла картинки ${mediaId}/480.avif`)
  })

  it('путь к картинке в тексте страницы — не картинка страницы: сборку не роняет и наружу не выкладывает', async () => {
    const storage = await storageWithImage()
    // Своя картинка, но не на опубликованной странице: файл в медиатеке есть
    const unpublished = 'b2222222-2222-4222-8222-222222222222'
    await storage.put(
      mediaKey(siteId, unpublished, '960.jpg'),
      new TextEncoder().encode('черновик'),
    )
    // Чужая или удалённая: файла нет нигде
    const unknown = 'c3333333-3333-4333-8333-333333333333'
    const outDir = await tempDir('text')
    await writeFile(
      join(outDir, 'index.html'),
      `${pageHtml('x')}<p>Скопировал адрес /media/${unknown}/960.jpg из админки</p>` +
        `<a href="/media/${unpublished}/960.jpg">ссылка</a>`,
    )
    await expect(
      copyReferencedMedia({ outDir, siteId, storage, mediaIds: published }),
    ).resolves.toBe(3)
    expect(await readdir(join(outDir, 'media'))).toEqual([mediaId])
  })

  it('убирает из _astro то, на что не ссылается ни страница, ни её CSS', async () => {
    const outDir = await tempDir('assets')
    await fakeRender()({ siteId, outDir })
    expect(await pruneUnusedAssets(outDir)).toEqual(['client.DEF456.js'])
    expect((await readdir(join(outDir, '_astro'))).sort()).toEqual([
      'font.XYZ.woff2',
      'page.ABC123.css',
    ])
  })
})

describe('сборка сайта в релиз', () => {
  it('новая версия — новая папка с картинками, current на неё, лишний бандл убран', async () => {
    const publishDir = await tempDir('publish')
    const build = staticSiteBuilder({
      publishDir,
      keepReleases: 5,
      storage: await storageWithImage(),
      render: fakeRender('Версия 1'),
    })
    expect(await releaseOutdated(publishDir, siteId)).toBe(true)
    const result = await build(siteId, new AbortController().signal)
    expect(result).toEqual({
      release: expect.any(String),
      peakRssBytes: 300 * 2 ** 20,
      warnings: [],
    })
    const current = join(publishDir, siteId, 'current')
    expect(await readFile(join(current, 'index.html'), 'utf8')).toContain('Версия 1')
    expect(await readdir(join(current, 'media', mediaId))).toHaveLength(3)
    expect(await readdir(join(current, '_astro'))).not.toContain('client.DEF456.js')
    expect(await releaseOutdated(publishDir, siteId)).toBe(false)
  })

  it('что рендерер не вывел, уходит в итог сборки', async () => {
    const publishDir = await tempDir('publish')
    const render = fakeRender()
    const warnings = ['Скрипт сайта не выведен: Unexpected token']
    const build = staticSiteBuilder({
      publishDir,
      keepReleases: 5,
      storage: await storageWithImage(),
      render: async (input) => ({ ...(await render(input)), warnings }),
    })
    expect(await build(siteId, new AbortController().signal)).toMatchObject({ warnings })
  })

  it('версия другого формата — прежней Averra или более новой — требует пересборки', async () => {
    const publishDir = await tempDir('publish')
    const options = {
      publishDir,
      keepReleases: 5,
      storage: await storageWithImage(),
    }
    const build = staticSiteBuilder({ ...options, render: fakeRender() })
    const signal = new AbortController().signal
    await build(siteId, signal)
    expect(await releaseOutdated(publishDir, siteId)).toBe(false)
    const marker = join(publishDir, siteId, 'current', RELEASE_MARKER)
    await writeFile(marker, '99\n')
    expect(await releaseOutdated(publishDir, siteId)).toBe(true)
    // Прежняя Averra номера не писала
    await rm(marker)
    expect(await releaseOutdated(publishDir, siteId)).toBe(true)
    await build(siteId, signal)
    expect(await releaseOutdated(publishDir, siteId)).toBe(false)
  })

  it('сбой сборки не трогает текущую версию и не оставляет мусора', async () => {
    const publishDir = await tempDir('publish')
    const storage = await storageWithImage()
    const options = { publishDir, keepReleases: 5, storage }
    const signal = new AbortController().signal
    const first = await staticSiteBuilder({ ...options, render: fakeRender('Версия 1') })(
      siteId,
      signal,
    )

    const broken: Render = async ({ outDir }) => {
      await writeFile(join(outDir, 'index.html'), 'половина сайта')
      throw new BuildFailure('Astro упал на странице «index»', 123)
    }
    const failure = staticSiteBuilder({ ...options, render: broken })(siteId, signal)
    await expect(failure).rejects.toMatchObject({
      message: 'Astro упал на странице «index»',
      peakRssBytes: 123,
    })
    const current = join(publishDir, siteId, 'current')
    expect(await readFile(join(current, 'index.html'), 'utf8')).toContain('Версия 1')
    expect(await readdir(join(publishDir, siteId, 'releases'))).toEqual([first.release])
  })

  it('сбой после сборки (нет картинки) — тоже прежняя версия, а пик памяти в ошибке', async () => {
    const publishDir = await tempDir('publish')
    const signal = new AbortController().signal
    const options = { publishDir, keepReleases: 5 }
    // Прежняя версия — без картинки: файла нет ни в ней, ни в медиатеке
    const textOnly: Render = async ({ outDir }) => {
      await writeFile(join(outDir, 'index.html'), '<h1>Версия 1</h1>')
      await writeMediaIds(outDir, [])
      return {}
    }
    const first = await staticSiteBuilder({
      ...options,
      storage: await storageWithImage(),
      render: textOnly,
    })(siteId, signal)
    const failure = staticSiteBuilder({
      ...options,
      storage: diskStorage(await tempDir('empty')),
      render: fakeRender('Версия 2'),
    })(siteId, signal)
    await expect(failure).rejects.toBeInstanceOf(BuildFailure)
    await expect(failure).rejects.toMatchObject({ peakRssBytes: 300 * 2 ** 20 })
    expect(await readdir(join(publishDir, siteId, 'releases'))).toEqual([first.release])
  })

  it('хранит keepReleases последних версий', async () => {
    const publishDir = await tempDir('publish')
    let tick = 0
    const build = staticSiteBuilder({
      publishDir,
      keepReleases: 2,
      storage: await storageWithImage(),
      render: fakeRender(),
      // Разное время — разные и сортируемые имена релизов
      now: () => new Date(Date.UTC(2026, 9, 16, 8, 0, tick++)),
    })
    const signal = new AbortController().signal
    const results = []
    for (let i = 0; i < 4; i += 1) results.push(await build(siteId, signal))
    expect((await readdir(join(publishDir, siteId, 'releases'))).sort()).toEqual(
      results.slice(-2).map((result) => result.release),
    )
  })
})
