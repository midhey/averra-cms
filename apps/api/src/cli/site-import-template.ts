import { readFile, stat } from 'node:fs/promises'
import { TEMPLATE_MAX_BYTES } from '@averra/schema'
import { diskStorage } from '../media/disk-storage'
import { sharpProcessor } from '../media/sharp-processor'
import { importTemplate, TemplateError } from '../modules/export/site-template'
import { requestBuildAndWait } from '../publish/request-build'
import { args, CliError, openDb, resolveSite, run } from './common'

await run(async () => {
  const { file } = args({ file: { type: 'string' } }, 'pnpm site:import-template --file <файл.zip>')
  if (!file) throw new CliError('Укажите --file <файл.zip>')
  let bytes: Uint8Array
  if (file === '-') {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of process.stdin) {
      const part = Buffer.from(chunk)
      size += part.length
      if (size > TEMPLATE_MAX_BYTES) throw new CliError('Архив шаблона больше 256 МБ')
      chunks.push(part)
    }
    bytes = Buffer.concat(chunks)
  } else {
    if ((await stat(file)).size > TEMPLATE_MAX_BYTES)
      throw new CliError('Архив шаблона больше 256 МБ')
    bytes = new Uint8Array(await readFile(file))
  }
  const { db, config, close } = await openDb()
  try {
    const site = await resolveSite(db, undefined)
    const storage = diskStorage(config.MEDIA_DIR)
    const result = await importTemplate({
      db,
      storage,
      images: sharpProcessor(),
      siteId: site.id,
      bytes,
    })
    console.log(
      `Шаблон импортирован: страниц — ${result.pages}, записей — ${result.records}, картинок — ${result.media}`,
    )
    if (config.PUBLISH_DIR) {
      // Собирает работающий API своей очередью: вторая сборка в этом процессе шла бы параллельно
      // с его сборками (двойной пик памяти, общие папки релизов). Ждём итог из журнала: самое
      // долгое — сборка, которая уже шла, и наша, обе с пределом PUBLISH_TIMEOUT_SECONDS
      const minutes = Math.ceil((config.PUBLISH_TIMEOUT_SECONDS * 2 + 60) / 60)
      console.log('Сайт собирает API: жду итог сборки')
      const build = await requestBuildAndWait(db, site.id, { timeoutMs: minutes * 60_000 })
      if (build.outcome === 'failed')
        throw new CliError(
          'Шаблон импортирован, но сборка не удалась. Причина — в журнале сборок; повторите «Собрать заново» в админке',
        )
      if (build.outcome === 'pending')
        throw new CliError(
          build.started
            ? `Шаблон импортирован, но сборка не закончилась за ${minutes} мин. Она продолжается: итог — в журнале сборок в админке`
            : `Шаблон импортирован, но API не взял сборку за ${minutes} мин — он запущен? Сборка ждёт в журнале: API возьмёт её после запуска`,
        )
      console.log('Сайт собран')
    }
  } catch (error) {
    if (error instanceof TemplateError) throw new CliError(error.message)
    throw error
  } finally {
    await close()
  }
})
