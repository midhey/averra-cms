import {
  type LearnAudioMap,
  type LearnAudioPhrase,
  type LearnAudioSettings,
  type LearnLessonContent,
  type LearnPlacementBank,
  learnAudioKeyInput,
  learnAudioPhraseId,
  learnAudioUrl,
  learnLessonAudioPhrases,
  learnPlacementAudioPhrases,
  readLearnAudioSettings,
} from '@averra/schema'
import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import type { Db } from '../../db/client'
import {
  learnAudio,
  learnCourses,
  learnLessons,
  learnPlacement,
  learnUnits,
  sites,
} from '../../db/schema'
import { learnAudioFileKey, type MediaStorage } from '../../media/storage'
import { sha256 } from '../../secrets'
import type { inspectLearnAudio } from './audio-format'

type QueueItem = LearnAudioPhrase & Pick<LearnAudioSettings, 'voice' | 'speed'> & { key: string }
type Catalog = {
  phrases: Map<string, QueueItem>
  courses: { slug: string; title: string; keys: Set<string> }[]
}

export function learnAudioRepo(db: Db, storage: MediaStorage) {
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
    return site && readLearnAudioSettings(site.settings)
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

  return {
    async saveSettings(siteId: string, settings: LearnAudioSettings) {
      const [updated] = await db
        .update(sites)
        .set({
          settings: sql`jsonb_set(${sites.settings}, '{learnAudio}', ${JSON.stringify(settings)}::jsonb)`,
        })
        .where(eq(sites.id, siteId))
        .returning({ id: sites.id })
      return updated && settings
    },

    async status(siteId: string, includeSample: boolean) {
      const settings = await settingsFor(siteId)
      if (!settings) return undefined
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
      if (includeSample && !sampleKey) {
        const [recording] = await db
          .select({ key: learnAudio.key, voice: learnAudio.voice, speed: learnAudio.speed })
          .from(learnAudio)
          .where(eq(learnAudio.siteId, siteId))
          .orderBy(desc(learnAudio.createdAt), asc(learnAudio.key))
          .limit(1)
        previousSample = recording
      }
      return {
        settings,
        queued: settings.enabled ? missing : 0,
        courses: coverage,
        ...(includeSample && sampleKey && { sampleKey }),
        ...(previousSample && {
          sampleKey: previousSample.key,
          samplePrevious:
            previousSample.voice !== settings.voice || previousSample.speed !== settings.speed,
        }),
      }
    },

    async queue(siteId: string, limit: number) {
      const settings = await settingsFor(siteId)
      if (!settings?.enabled) return { items: [], queued: 0 }
      const [{ phrases }, ready] = await Promise.all([
        catalog(siteId, settings),
        readyKeys(siteId, settings),
      ])
      const items: QueueItem[] = []
      let queued = 0
      for (const item of phrases.values()) {
        if (ready.has(item.key)) continue
        queued++
        if (items.length < limit) items.push(item)
      }
      return { items, queued }
    },

    async pending(siteId: string, key: string) {
      const settings = await settingsFor(siteId)
      if (!settings?.enabled) return undefined
      const item = (await catalog(siteId, settings)).phrases.get(key)
      return item && !(await findFile(siteId, key)) ? item : undefined
    },

    async save(
      siteId: string,
      tokenId: string,
      item: QueueItem,
      data: Uint8Array,
      info: NonNullable<ReturnType<typeof inspectLearnAudio>>,
    ) {
      const file = learnAudioFileKey(siteId, item.key, info.mimeType)
      const phraseHash = await sha256(learnAudioPhraseId(item))
      return db.transaction(async (tx) => {
        const [site] = await tx
          .select({ settings: sites.settings })
          .from(sites)
          .where(eq(sites.id, siteId))
          .for('share')
        if (!site) return false
        const settings = readLearnAudioSettings(site.settings)
        if (!settings.enabled || settings.voice !== item.voice || settings.speed !== item.speed)
          return false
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
            uploadedByToken: tokenId,
          })
          .onConflictDoNothing()
          .returning({ key: learnAudio.key })
        if (!saved) return false
        await storage.put(file, data)
        return true
      })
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
      for (const row of rows) {
        const id = byHash.get(row.phraseHash)
        if (id && (!keys[id] || (row.voice === settings.voice && row.speed === settings.speed)))
          keys[id] = row.key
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
