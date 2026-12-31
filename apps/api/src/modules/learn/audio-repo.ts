import {
  type LearnAudioEngine,
  type LearnAudioFailureReason,
  type LearnAudioMap,
  type LearnAudioPhrase,
  type LearnAudioSettings,
  type LearnAudioSettingsInput,
  type LearnLessonContent,
  type LearnPlacementBank,
  learnAudioKeyInput,
  learnAudioPhraseId,
  learnAudioUrl,
  learnLessonAudioPhrases,
  learnPlacementAudioPhrases,
  readLearnAudioEngine,
  readLearnAudioSettings,
} from '@averra/schema'
import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  apiTokens,
  learnAudio,
  learnCourses,
  learnLessons,
  learnPlacement,
  learnRevisions,
  learnUnits,
  sites,
} from '../../db/schema'
import { learnAudioFileKey, type MediaStorage } from '../../media/storage'
import { sha256 } from '../../secrets'
import { settingsDiffer } from '../../settings-version'
import type { inspectLearnAudio } from './audio-format'

export type QueueItem = LearnAudioPhrase &
  Pick<LearnAudioSettings, 'voice' | 'speed'> & { key: string }
type Catalog = {
  phrases: Map<string, QueueItem>
  courses: { slug: string; title: string; keys: Set<string> }[]
}

/** Кто записывает: сервер установки или компьютер (id его токена) */
export type LearnAudioWorker = 'server' | (string & {})
type PhraseFailures = Map<LearnAudioWorker, { reason: LearnAudioFailureReason; until: number }>
export const usesServer = (engine: LearnAudioEngine) => engine !== 'computer'

// Пачка компьютера — 25 фраз, на слабом процессоре это минуты. Каждая загрузка продлевает бронь
const CLAIM_MS = 5 * 60_000
// По записям за это время видно, кто работает сейчас и с какой скоростью
const RECENT_MS = 2 * 60_000
// Сбой мог быть случайным (не хватило памяти): через час фраза пробуется снова
const RETRY_FAILED_MS = 60 * 60_000
const FAILED_SHOWN = 5
const FAILED_TEXT = 160
const DAY_MS = 24 * 60 * 60_000
// Ненужная запись ещё лежит этот срок: текст или голос могут вернуть, а у ученика открыт урок
const UNUSED_KEEP_MS = 30 * DAY_MS
// Сколько версий уроков читается за раз и сколько записей меняется за один проход
const REVISIONS_PAGE = 200
const CLEANUP_BATCH = 5000

type Recording = { key: string; phraseHash: string; voice: string; speed: number }

/**
 * Какую запись фразы слышит ученик: нынешним голосом, а без неё — самую свежую из прежних.
 * rows — от новых к старым
 */
function servedKeys(rows: Recording[], { voice, speed }: LearnAudioSettings) {
  const served = new Map<string, string>()
  for (const row of rows)
    if (!served.has(row.phraseHash) || (row.voice === voice && row.speed === speed))
      served.set(row.phraseHash, row.key)
  return served
}

export function learnAudioRepo(db: Db, storage: MediaStorage) {
  // Процесс API один, поэтому брони живут в памяти. После перезапуска фразу могут записать двое,
  // но сохранится одна запись: ключ уникален
  const claims = new Map<string, Map<string, { by: LearnAudioWorker; until: number }>>()
  // Кто какую фразу не смог записать. Отложена она только для него: другой исполнитель может смочь
  const failures = new Map<string, Map<string, PhraseFailures>>()
  const recent = new Map<string, { by: LearnAudioWorker; at: number }[]>()
  const waiters = new Set<() => void>()
  // API останавливается: ждать работы больше незачем
  let stopping = false
  const catalogs = new Map<string, { version: string; value: Promise<Catalog> }>()
  const publishedCourse = (siteId: string) =>
    and(eq(learnCourses.siteId, siteId), isNotNull(learnCourses.published))
  const courses = (siteId: string, contents: boolean) =>
    db
      .select({
        id: learnCourses.id,
        slug: learnCourses.slug,
        version: learnCourses.version,
        title: sql<string>`${learnCourses.published}->>'title'`,
        placementStamp: sql<string | null>`md5(${learnPlacement.published}::text)`,
        placement: contents ? learnPlacement.published : sql<LearnPlacementBank | null>`null`,
      })
      .from(learnCourses)
      .leftJoin(learnPlacement, eq(learnPlacement.courseId, learnCourses.id))
      .where(publishedCourse(siteId))
      .orderBy(asc(learnCourses.position), asc(learnCourses.slug))
  const lessons = (siteId: string, contents: boolean) =>
    db
      .select({
        id: learnLessons.id,
        courseId: learnLessons.courseId,
        version: learnLessons.version,
        published: contents ? learnLessons.published : sql<LearnLessonContent | null>`null`,
      })
      .from(learnCourses)
      .innerJoin(
        learnUnits,
        and(eq(learnUnits.courseId, learnCourses.id), isNotNull(learnUnits.published)),
      )
      .innerJoin(learnLessons, eq(learnLessons.unitId, learnUnits.id))
      .where(and(publishedCourse(siteId), isNotNull(learnLessons.published)))
      .orderBy(
        asc(learnUnits.position),
        asc(learnUnits.key),
        asc(learnLessons.position),
        asc(learnLessons.key),
        asc(learnLessons.id),
      )

  const publication = (siteId: string, contents: boolean) =>
    Promise.all([courses(siteId, contents), lessons(siteId, contents)])

  function versionOf(
    { voice, speed }: LearnAudioSettings,
    [courseRows, lessonRows]: Awaited<ReturnType<typeof publication>>,
  ) {
    return JSON.stringify([
      voice,
      speed,
      courseRows.map(({ id, version, placementStamp }) => [id, version, placementStamp]),
      lessonRows.map(({ id, version }) => [id, version]),
    ])
  }

  async function buildCatalog(
    { voice, speed }: LearnAudioSettings,
    [courseRows, lessonRows]: Awaited<ReturnType<typeof publication>>,
  ): Promise<Catalog> {
    const byCourse = new Map(
      courseRows.map(({ id, slug, title, placement }) => [
        id,
        { slug, title, phrases: placement ? learnPlacementAudioPhrases(placement) : [] },
      ]),
    )
    for (const lesson of lessonRows) {
      if (lesson.published)
        byCourse.get(lesson.courseId)?.phrases.push(...learnLessonAudioPhrases(lesson.published))
    }
    const queue = new Map<string, Promise<QueueItem>>()
    const coverage = await Promise.all(
      [...byCourse.values()].map(async (course) => {
        const keys = await Promise.all(
          course.phrases.map(async (phrase) => {
            const id = learnAudioPhraseId(phrase)
            let item = queue.get(id)
            if (!item) {
              item = sha256(learnAudioKeyInput(phrase, { voice, speed })).then((key) => ({
                ...phrase,
                key,
                voice,
                speed,
              }))
              queue.set(id, item)
            }
            return (await item).key
          }),
        )
        return { slug: course.slug, title: course.title, keys: new Set(keys) }
      }),
    )
    const items = await Promise.all(queue.values())
    return { phrases: new Map(items.map((item) => [item.key, item])), courses: coverage }
  }

  async function catalog(siteId: string, settings: LearnAudioSettings) {
    // Импорт и публикация меняют версии. Опрос очереди и каждый PUT не должны заново
    // читать тексты всех уроков и хешировать тысячи фраз.
    const version = versionOf(settings, await publication(siteId, false))
    const cached = catalogs.get(siteId)
    if (cached?.version === version) return cached.value
    const value = publication(siteId, true).then((snapshot) => {
      // Если публикация пришлась между чтениями, следующий запрос возьмёт свежий снимок.
      if (versionOf(settings, snapshot) !== version && catalogs.get(siteId)?.value === value)
        catalogs.delete(siteId)
      return buildCatalog(settings, snapshot)
    })
    catalogs.set(siteId, { version, value })
    try {
      return await value
    } catch (error) {
      if (catalogs.get(siteId)?.value === value) catalogs.delete(siteId)
      throw error
    }
  }

  async function settingsFor(siteId: string) {
    const [site] = await db
      .select({ settings: sites.settings })
      .from(sites)
      .where(eq(sites.id, siteId))
    return (
      site && {
        settings: readLearnAudioSettings(site.settings),
        engine: readLearnAudioEngine(site.settings),
      }
    )
  }

  function claimsOf(siteId: string) {
    const site = claims.get(siteId) ?? new Map<string, { by: LearnAudioWorker; until: number }>()
    claims.set(siteId, site)
    for (const [key, { until }] of site) if (until <= Date.now()) site.delete(key)
    return site
  }

  /** Фразы без записи, на которых споткнулся хотя бы один из выбранных исполнителей, — для владельца */
  async function failedPhrases(
    siteId: string,
    engine: LearnAudioEngine,
    phrases: Catalog['phrases'],
    ready: Set<string>,
  ) {
    const site = failures.get(siteId)
    if (!site?.size) return []
    // Отключённый компьютер свои фразы уже не повторит: его отказы больше ничего не значат
    const computers = await db
      .select({ id: apiTokens.id })
      .from(apiTokens)
      .where(and(eq(apiTokens.siteId, siteId), isNull(apiTokens.revokedAt)))
    const active = new Set<LearnAudioWorker>(['server', ...computers.map(({ id }) => id)])
    const failed: { key: string; text: string; reason: LearnAudioFailureReason }[] = []
    for (const [key, workers] of site) {
      const phrase = phrases.get(key)
      // Записал другой, поменяли текст или голос
      if (!phrase || ready.has(key)) {
        site.delete(key)
        continue
      }
      for (const by of workers.keys()) if (!active.has(by)) workers.delete(by)
      const reasons = [...workers].flatMap(([by, { reason }]) =>
        (by === 'server' ? usesServer(engine) : engine !== 'server') ? [reason] : [],
      )
      if (!reasons.length) continue
      const { text } = phrase
      failed.push({
        key,
        text: text.length > FAILED_TEXT ? `${text.slice(0, FAILED_TEXT).trimEnd()}…` : text,
        reason: reasons.includes('long') ? 'long' : 'failed',
      })
    }
    return failed
  }

  function recentOf(siteId: string) {
    const fresh = (recent.get(siteId) ?? []).filter(({ at }) => at > Date.now() - RECENT_MS)
    recent.set(siteId, fresh)
    return fresh
  }

  async function readyKeys(siteId: string, { voice, speed }: LearnAudioSettings) {
    const rows = await db
      .select({ key: learnAudio.key })
      .from(learnAudio)
      .where(
        and(
          eq(learnAudio.siteId, siteId),
          eq(learnAudio.voice, voice),
          eq(learnAudio.speed, speed),
        ),
      )
    return new Set(rows.map(({ key }) => key))
  }

  async function findFile(siteId: string, key: string) {
    const [file] = await db
      .select({ file: learnAudio.file, mimeType: learnAudio.mimeType })
      .from(learnAudio)
      .where(and(eq(learnAudio.siteId, siteId), eq(learnAudio.key, key)))
    return file
  }

  /**
   * Все фразы, которые могут понадобиться: черновики и опубликованные уроки и тесты уровня, а
   * также версии из истории — их можно вернуть
   */
  async function neededPhrases(siteId: string) {
    const phrases: LearnAudioPhrase[] = []
    const addLesson = (content: LearnLessonContent | null) => {
      if (content) phrases.push(...learnLessonAudioPhrases(content))
    }
    const addBank = (bank: LearnPlacementBank | null | undefined) => {
      if (bank) phrases.push(...learnPlacementAudioPhrases(bank))
    }
    const ofSite = eq(learnCourses.siteId, siteId)
    const lessonRows = await db
      .select({ draft: learnLessons.draft, published: learnLessons.published })
      .from(learnLessons)
      .innerJoin(learnCourses, eq(learnCourses.id, learnLessons.courseId))
      .where(ofSite)
    for (const { draft, published } of lessonRows) {
      addLesson(draft)
      addLesson(published)
    }
    const banks = await db
      .select({ draft: learnPlacement.draft, published: learnPlacement.published })
      .from(learnPlacement)
      .innerJoin(learnCourses, eq(learnCourses.id, learnPlacement.courseId))
      .where(ofSite)
    for (const { draft, published } of banks) {
      addBank(draft)
      addBank(published)
    }
    // Версий с полными текстами уроков накапливается много: по частям, чтобы не держать все разом
    for (let after: string | undefined; ; ) {
      const page = await db
        .select({ id: learnRevisions.id, content: learnRevisions.content })
        .from(learnRevisions)
        .innerJoin(learnCourses, eq(learnCourses.id, learnRevisions.courseId))
        .where(and(ofSite, after ? gt(learnRevisions.id, after) : undefined))
        .orderBy(asc(learnRevisions.id))
        .limit(REVISIONS_PAGE)
      for (const { content } of page) {
        if (content.type === 'lesson') addLesson(content.content)
        else addBank(content.placement)
      }
      after = page.at(-1)?.id
      if (page.length < REVISIONS_PAGE) break
    }
    const ids = new Set(phrases.map(learnAudioPhraseId))
    return new Set(await Promise.all([...ids].map((id) => sha256(id))))
  }

  /**
   * Отмечает ненужные записи сайта и удаляет из базы те, что не нужны дольше UNUSED_KEEP_MS. Файлы —
   * отдельно и после фиксации (removeOrphans): откат вернул бы строки, но не удалённые файлы
   */
  async function cleanupSite(siteId: string, now: Date) {
    const settings = (await settingsFor(siteId))?.settings
    if (!settings) return 0
    const rows = await db
      .select({
        key: learnAudio.key,
        phraseHash: learnAudio.phraseHash,
        voice: learnAudio.voice,
        speed: learnAudio.speed,
        unusedSince: learnAudio.unusedSince,
      })
      .from(learnAudio)
      .where(eq(learnAudio.siteId, siteId))
      .orderBy(desc(learnAudio.createdAt), asc(learnAudio.key))
    if (!rows.length) return 0
    const needed = await neededPhrases(siteId)
    const keep = new Set(
      servedKeys(
        rows.filter(({ phraseHash }) => needed.has(phraseHash)),
        settings,
      ).values(),
    )
    const keysWhere = (match: (row: (typeof rows)[number]) => boolean) =>
      rows
        .filter(match)
        .slice(0, CLEANUP_BATCH)
        .map(({ key }) => key)
    const these = (keys: string[]) =>
      and(eq(learnAudio.siteId, siteId), inArray(learnAudio.key, keys))

    const back = keysWhere((row) => keep.has(row.key) && row.unusedSince !== null)
    if (back.length) await db.update(learnAudio).set({ unusedSince: null }).where(these(back))
    const fresh = keysWhere((row) => !keep.has(row.key) && row.unusedSince === null)
    if (fresh.length) await db.update(learnAudio).set({ unusedSince: now }).where(these(fresh))

    const before = now.getTime() - UNUSED_KEEP_MS
    const expired = keysWhere(
      (row) =>
        !keep.has(row.key) && row.unusedSince !== null && row.unusedSince.getTime() <= before,
    )
    if (!expired.length) return 0
    return db.transaction(async (tx) => {
      // Замок сайта держит смену голоса: она решает, какие записи ненужные
      const [site] = await tx
        .select({ settings: sites.settings })
        .from(sites)
        .where(eq(sites.id, siteId))
        .for('update')
      const current = site && readLearnAudioSettings(site.settings)
      // Голос успели сменить: что нужно, решит следующий проход
      if (current?.voice !== settings.voice || current.speed !== settings.speed) return 0
      const removed = await tx
        .delete(learnAudio)
        .where(these(expired))
        .returning({ key: learnAudio.key })
      return removed.length
    })
  }

  /**
   * Удаляет файлы, которых нет в базе: записи, только что убранные чисткой, и оставшиеся после сбоя —
   * удаление прервалось, или save() записал файл, а строка не зафиксировалась
   */
  async function removeOrphans(siteId: string) {
    const orphans = async (source: Pick<Db, 'select'>) => {
      const files = await storage.learnAudioFiles(siteId)
      if (!files.length) return []
      const rows = await source
        .select({ file: learnAudio.file })
        .from(learnAudio)
        .where(eq(learnAudio.siteId, siteId))
      const known = new Set(rows.map(({ file }) => file))
      return files.filter((file) => !known.has(file))
    }
    // Обычно лишнего нет, и замок сайта не нужен
    if (!(await orphans(db)).length) return
    await db.transaction(async (tx) => {
      // Замок сайта держит save(): фразу могли записать заново под тем же именем, и её строка либо уже
      // видна, либо появится после удаления вместе с новым файлом
      await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for('update')
      await storage.remove(await orphans(tx))
    })
  }

  let cleanedAt = Number.NEGATIVE_INFINITY

  return {
    /**
     * Раз в сутки удаляет записи, которые давно ничему не нужны: после смены голоса или текста
     * они копились бы на диске и в бэкапах. Возвращает число удалённых
     */
    async cleanup(now: Date) {
      if (now.getTime() - cleanedAt < DAY_MS) return 0
      cleanedAt = now.getTime()
      let removed = 0
      // Все сайты, а не только с записями: файлы могли остаться и после удаления последней
      for (const { id } of await db.select({ id: sites.id }).from(sites)) {
        removed += await cleanupSite(id, now)
        await removeOrphans(id)
      }
      return removed
    },

    /** Есть новая работа: разбудить ждущие запросы очереди */
    wake() {
      for (const resolve of waiters) resolve()
    },

    /** Остановка API: ждущие компьютеры получают ответ сразу, иначе они держали бы её до 20 секунд */
    stopWaiting() {
      stopping = true
      for (const resolve of waiters) resolve()
    },

    async engine(siteId: string) {
      return (await settingsFor(siteId))?.engine
    },

    /** version — версия присланных полей, от которой шла правка: другая — ничего не записано */
    saveSettings(siteId: string, input: LearnAudioSettingsInput, version?: string) {
      const { engine, ...settings } = input
      const patch = JSON.stringify({
        learnAudio: settings,
        ...(engine && { learnAudioEngine: engine }),
      })
      return db.transaction(async (tx) => {
        const [site] = await tx
          .select({ settings: sites.settings })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('update')
        if (!site) return undefined
        const saved = {
          ...readLearnAudioSettings(site.settings),
          engine: readLearnAudioEngine(site.settings),
        }
        if (settingsDiffer(version, saved, input)) return 'changed'
        await tx
          .update(sites)
          .set({ settings: sql`${sites.settings} || ${patch}::jsonb` })
          .where(eq(sites.id, siteId))
        return { ...settings, engine: engine ?? saved.engine }
      })
    },

    /** Сайты, фразы которых записывает сервер */
    async serverSites() {
      const rows = await db.select({ id: sites.id, settings: sites.settings }).from(sites)
      return rows
        .filter(
          ({ settings }) =>
            readLearnAudioSettings(settings).enabled && usesServer(readLearnAudioEngine(settings)),
        )
        .map(({ id }) => id)
    },

    /** Озвучка черновика урока: что записано, что в очереди и что ждёт публикации */
    async lesson(siteId: string, lessonId: string) {
      const [found, [row]] = await Promise.all([
        settingsFor(siteId),
        db
          .select({ draft: learnLessons.draft })
          .from(learnLessons)
          .innerJoin(learnUnits, eq(learnUnits.id, learnLessons.unitId))
          .innerJoin(learnCourses, eq(learnCourses.id, learnUnits.courseId))
          .where(and(eq(learnLessons.id, lessonId), eq(learnCourses.siteId, siteId))),
      ])
      if (!found || !row) return undefined
      const { settings } = found
      if (!settings.enabled) return { enabled: false as const }
      const [{ phrases }, ready, keys] = await Promise.all([
        catalog(siteId, settings),
        readyKeys(siteId, settings),
        Promise.all(
          learnLessonAudioPhrases(row.draft).map((phrase) =>
            sha256(learnAudioKeyInput(phrase, settings)),
          ),
        ),
      ])
      const missing = keys.filter((key) => !ready.has(key))
      const queued = missing.filter((key) => phrases.has(key)).length
      return {
        enabled: true as const,
        voice: settings.voice,
        total: keys.length,
        ready: keys.length - missing.length,
        queued,
        unpublished: missing.length - queued,
        active: recentOf(siteId).length > 0 || claimsOf(siteId).size > 0,
      }
    },

    async status(siteId: string, forAdmin: boolean) {
      const found = await settingsFor(siteId)
      if (!found) return undefined
      const { settings, engine } = found
      const [{ phrases, courses }, ready] = await Promise.all([
        catalog(siteId, settings),
        readyKeys(siteId, settings),
      ])
      let missing = 0
      let sampleKey: string | undefined
      for (const key of phrases.keys()) {
        if (ready.has(key)) sampleKey ??= key
        else missing++
      }
      const coverage = courses.map(({ slug, title, keys }) => ({
        slug,
        title,
        total: keys.size,
        ready: [...keys].filter((key) => ready.has(key)).length,
      }))
      let previousSample: { key: string; voice: string; speed: number } | undefined
      if (forAdmin && !sampleKey) {
        const [recording] = await db
          .select({ key: learnAudio.key, voice: learnAudio.voice, speed: learnAudio.speed })
          .from(learnAudio)
          .where(eq(learnAudio.siteId, siteId))
          .orderBy(desc(learnAudio.createdAt), asc(learnAudio.key))
          .limit(1)
        previousSample = recording
      }
      const failed = settings.enabled ? await failedPhrases(siteId, engine, phrases, ready) : []
      const saves = recentOf(siteId)
      const first = saves[0]
      const workers = new Set([
        ...saves.map(({ by }) => by),
        ...[...claimsOf(siteId).values()].map(({ by }) => by),
      ])
      return {
        settings,
        engine,
        queued: settings.enabled ? missing : 0,
        total: phrases.size,
        ready: phrases.size - missing,
        failed: { total: failed.length, phrases: forAdmin ? failed.slice(0, FAILED_SHOWN) : [] },
        // id компьютеров экран сопоставит со своим списком: токену API их имена не нужны
        workers: missing && settings.enabled ? [...workers] : [],
        // Скорость по двум-трём записям скачет: пока их мало, срок не обещаем
        ...(first &&
          missing > failed.length &&
          saves.length >= 3 && {
            secondsLeft: Math.ceil(
              ((Date.now() - first.at) / saves.length / 1000) * (missing - failed.length),
            ),
          }),
        courses: coverage,
        ...(forAdmin && sampleKey && { sampleKey }),
        ...(previousSample && {
          sampleKey: previousSample.key,
          samplePrevious:
            previousSample.voice !== settings.voice || previousSample.speed !== settings.speed,
        }),
      }
    },

    /**
     * Фразы для одного исполнителя. Выданная пачка бронируется за ним, чужие брони не видны ни в
     * списке, ни в счётчике, как и фразы, которые он недавно не смог записать
     */
    async queue(siteId: string, by: LearnAudioWorker, limit: number) {
      const found = await settingsFor(siteId)
      const allowed =
        by === 'server' ? found && usesServer(found.engine) : found?.engine !== 'server'
      if (!found?.settings.enabled || !allowed) return { items: [], queued: 0 }
      const { settings } = found
      const [{ phrases }, ready] = await Promise.all([
        catalog(siteId, settings),
        readyKeys(siteId, settings),
      ])
      const items: QueueItem[] = []
      const taken = claimsOf(siteId)
      const failed = failures.get(siteId)
      let queued = 0
      for (const item of phrases.values()) {
        const claim = taken.get(item.key)
        const retryAt = failed?.get(item.key)?.get(by)?.until ?? 0
        if (ready.has(item.key) || (claim && claim.by !== by) || retryAt > Date.now()) continue
        queued++
        if (items.length < limit) items.push(item)
      }
      // Одну фразу коннектор просит только ради счётчика (status): бронь на неё лишняя
      if (by === 'server' || limit > 1)
        for (const { key } of items) taken.set(key, { by, until: Date.now() + CLAIM_MS })
      return { items, queued }
    },

    /** Исполнитель не смог записать фразу: остальные идут дальше, а её он получит позже */
    fail(siteId: string, by: LearnAudioWorker, key: string, reason: LearnAudioFailureReason) {
      const site = failures.get(siteId) ?? new Map<string, PhraseFailures>()
      const workers: PhraseFailures = site.get(key) ?? new Map()
      // Длинная запись короче не станет: до правки текста (это уже другой ключ) повторять незачем
      workers.set(by, {
        reason,
        until: reason === 'long' ? Number.POSITIVE_INFINITY : Date.now() + RETRY_FAILED_MS,
      })
      failures.set(siteId, site.set(key, workers))
      const taken = claimsOf(siteId)
      if (taken.get(key)?.by === by) taken.delete(key)
    },

    /** Снять брони исполнителя: он остановился, и фразы может взять другой */
    release(siteId: string, by: LearnAudioWorker) {
      const taken = claimsOf(siteId)
      for (const [key, claim] of taken) if (claim.by === by) taken.delete(key)
    },

    /** Подождать работу. false — ждать дальше незачем: компьютер отключился или API останавливают */
    async waitForWork(ms: number, signal?: AbortSignal) {
      if (stopping || signal?.aborted) return false
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          waiters.delete(done)
          signal?.removeEventListener('abort', done)
          resolve()
        }
        const timer = setTimeout(done, ms)
        waiters.add(done)
        signal?.addEventListener('abort', done)
      })
      return !stopping && !signal?.aborted
    },

    async pending(siteId: string, key: string) {
      const settings = (await settingsFor(siteId))?.settings
      if (!settings?.enabled) return undefined
      const item = (await catalog(siteId, settings)).phrases.get(key)
      return item && !(await findFile(siteId, key)) ? item : undefined
    },

    async save(
      siteId: string,
      by: LearnAudioWorker,
      item: QueueItem,
      data: Uint8Array,
      info: NonNullable<ReturnType<typeof inspectLearnAudio>>,
    ) {
      const file = learnAudioFileKey(siteId, item.key, info.mimeType)
      const phraseHash = await sha256(learnAudioPhraseId(item))
      const stored = await db.transaction(async (tx) => {
        const [site] = await tx
          .select({ settings: sites.settings })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('share')
        if (!site) return false
        const settings = readLearnAudioSettings(site.settings)
        if (!settings.enabled || settings.voice !== item.voice || settings.speed !== item.speed)
          return false
        // Загрузка могла начаться до отключения. Отзыв меняет эту же строку и дождётся записи.
        if (by !== 'server') {
          const [computer] = await tx
            .select({ id: apiTokens.id })
            .from(apiTokens)
            .where(
              and(
                eq(apiTokens.id, by),
                eq(apiTokens.siteId, siteId),
                eq(apiTokens.learnAudio, true),
                isNull(apiTokens.revokedAt),
              ),
            )
            .for('share')
          if (!computer) return 'revoked' as const
        }
        const claim = claimsOf(siteId).get(item.key)
        if (claim && claim.by !== by) return false
        // Гонку за ключ решает уникальная строка. Пока запись не зафиксирована, файл не выдаётся.
        const [saved] = await tx
          .insert(learnAudio)
          .values({
            ...item,
            siteId,
            file,
            phraseHash,
            ...info,
            bytes: data.byteLength,
            uploadedByToken: by === 'server' ? null : by,
          })
          .onConflictDoNothing()
          .returning({ key: learnAudio.key })
        if (!saved) return false
        await storage.put(file, data)
        return true
      })
      const taken = claimsOf(siteId)
      if (taken.get(item.key)?.by === by) taken.delete(item.key)
      for (const claim of taken.values()) if (claim.by === by) claim.until = Date.now() + CLAIM_MS
      if (stored === true) recentOf(siteId).push({ by, at: Date.now() })
      return stored
    },

    async available(
      siteId: string,
      rawSettings: Record<string, unknown>,
      phrases: LearnAudioPhrase[],
    ): Promise<LearnAudioMap | undefined> {
      const settings = readLearnAudioSettings(rawSettings)
      if (!settings.enabled || !phrases.length) return undefined
      const ids = new Set(phrases.map(learnAudioPhraseId))
      const byHash = new Map(
        await Promise.all([...ids].map(async (id) => [await sha256(id), id] as const)),
      )
      const rows = await db
        .select({
          key: learnAudio.key,
          phraseHash: learnAudio.phraseHash,
          voice: learnAudio.voice,
          speed: learnAudio.speed,
        })
        .from(learnAudio)
        .where(
          and(eq(learnAudio.siteId, siteId), inArray(learnAudio.phraseHash, [...byHash.keys()])),
        )
        .orderBy(desc(learnAudio.createdAt), asc(learnAudio.key))
      const keys: LearnAudioMap['keys'] = {}
      for (const [hash, key] of servedKeys(rows, settings)) {
        const id = byHash.get(hash)
        if (id) keys[id] = key
      }
      const ready = Object.values(keys)
      if (ready.length)
        return { keys, urls: Object.fromEntries(ready.map((key) => [key, learnAudioUrl(key)])) }
    },

    async read(siteId: string, key: string) {
      const file = await findFile(siteId, key)
      if (!file) return undefined
      const data = await storage.get(file.file)
      return data && { data, mimeType: file.mimeType }
    },
  }
}

export type LearnAudioRepo = ReturnType<typeof learnAudioRepo>
