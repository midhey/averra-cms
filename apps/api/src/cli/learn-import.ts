import { resolve } from 'node:path'
import { invocationDirectory } from '../config'
import { importLearnCourses, importLearnReference } from '../modules/learn/import'
import { importSlugs, learnImportFormats } from '../modules/learn/import-formats'
import { args, CliError, openDb, resolveSite, run } from './common'

// Команды без --format писались, пока формат был один, — они продолжают работать.
const defaultFormat = 'englishbook'
const usage =
  'pnpm learn:import --from <папка> [--format <формат>] [--course <роль>=<слаг>]… ' +
  '[--all-free | --only reference]'

function cliError(message: string) {
  return (error: unknown): never => {
    throw new CliError(`${message} ${error instanceof Error ? error.message : String(error)}`)
  }
}

await run(async () => {
  const {
    from,
    format: formatName = defaultFormat,
    course = [],
    'all-free': allFree,
    only,
  } = args(
    {
      from: { type: 'string' },
      format: { type: 'string' },
      course: { type: 'string', multiple: true },
      'all-free': { type: 'boolean' },
      only: { type: 'string' },
    },
    usage,
  )
  if (!from?.trim()) throw new CliError(`Укажите --from <папка>\n\n${usage}`)
  const format = Object.hasOwn(learnImportFormats, formatName)
    ? learnImportFormats[formatName]
    : undefined
  if (!format)
    throw new CliError(
      `Неизвестный формат «${formatName}». Есть: ${Object.keys(learnImportFormats).join(', ')}`,
    )

  if (only !== undefined && only !== 'reference')
    throw new CliError('Поддерживаемое значение флага — --only reference')
  if (only === 'reference' && allFree)
    throw new CliError('Используйте --only reference без --all-free')

  let slugs: Record<string, string>
  try {
    slugs = importSlugs(format, course)
  } catch (error) {
    return cliError('Проверьте --course.')(error)
  }
  const referenceSlug = format.referenceCourse ? slugs[format.referenceCourse] : undefined
  const checkArticleCount = (count: number) => {
    if (format.articleCount !== undefined && count !== format.articleCount)
      console.warn(
        `Число статей ${referenceSlug} отличается от контрольного числа ${format.articleCount}`,
      )
  }

  const source = resolve(invocationDirectory(), from)
  const readError = cliError(`Не удалось прочитать ${format.title}.`)
  if (only === 'reference') {
    if (!format.loadReference || !referenceSlug)
      throw new CliError(`У формата ${format.title} нет справочника`)
    const articles = await format.loadReference(source).catch(readError)
    const { db, close } = await openDb()
    try {
      const site = await resolveSite(db, undefined)
      const count = await importLearnReference(db, site.id, referenceSlug, articles).catch(
        cliError('Не удалось импортировать справочник.'),
      )
      console.log(`Сайт «${site.name}», курс ${referenceSlug}: импортировано статей — ${count}`)
      checkArticleCount(count)
    } finally {
      await close()
    }
    return
  }

  const options = { allFree: allFree === true, slugs }
  const courses = await format.loadCourses(source, options).catch(readError)
  // Контрольные числа заданы по ролям курсов формата, а статистика импорта — по слагам сайта.
  const roleOf = new Map(Object.entries(slugs).map(([role, slug]) => [slug, role]))
  const { db, close } = await openDb()
  try {
    const site = await resolveSite(db, undefined)
    const stats = await importLearnCourses(db, site.id, courses)
    console.log(`Сайт «${site.name}»: импортировано курсов — ${stats.length}`)
    for (const { slug, units, lessons, exercises, questions, articles } of stats) {
      const role = roleOf.get(slug)
      const expected = role === undefined ? undefined : format.lessonCounts?.[role]
      const note = expected === undefined ? '' : ` (ожидалось ${expected})`
      console.log(
        `${slug} — юнитов: ${units}, уроков: ${lessons}${note}, упражнений: ${exercises}, вопросов теста: ${questions}, статей: ${articles}`,
      )
      if (expected !== undefined && lessons !== expected)
        console.warn(`Число уроков ${slug} отличается от контрольной суммы ${format.title}`)
      if (slug === referenceSlug) checkArticleCount(articles)
    }
  } finally {
    await close()
  }
})
