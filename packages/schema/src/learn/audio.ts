import { z } from 'zod'
import { Uuid } from '../id'
import type { LearnLessonContent } from './course'
import type { LearnPlacementBank } from './placement'

export const learnAudioLanguage = 'en-US'
export const LearnAudioVoice = z.enum([
  'af_heart',
  'af_bella',
  'am_michael',
  'bf_emma',
  'bm_george',
])
export type LearnAudioVoice = z.infer<typeof LearnAudioVoice>

export const learnAudioVoices = {
  af_heart: { name: 'Heart', about: 'женский, американский' },
  af_bella: { name: 'Bella', about: 'женский, американский' },
  am_michael: { name: 'Michael', about: 'мужской, американский' },
  bf_emma: { name: 'Emma', about: 'женский, британский' },
  bm_george: { name: 'George', about: 'мужской, британский' },
} satisfies Record<LearnAudioVoice, { name: string; about: string }>

export const learnAudioLimits = {
  bytes: 2 * 1024 * 1024,
  durationMs: 120_000,
  defaultQueueLimit: 25,
  queueLimit: 100,
  pairingMs: 10 * 60_000,
  speedMin: 0.5,
  speedMax: 2,
  speedStep: 0.05,
  /** Сколько API держит запрос пустой очереди: коннектор узнаёт о новой фразе почти сразу */
  queueWaitSeconds: 20,
} as const

export const LearnAudioSettings = z.strictObject({
  enabled: z.boolean(),
  voice: LearnAudioVoice,
  speed: z
    .number()
    .min(learnAudioLimits.speedMin)
    .max(learnAudioLimits.speedMax)
    .multipleOf(learnAudioLimits.speedStep, 'Меняйте скорость с шагом 0,05'),
})
export type LearnAudioSettings = z.infer<typeof LearnAudioSettings>

const defaultSettings: LearnAudioSettings = { enabled: false, voice: 'af_heart', speed: 1 }

export function readLearnAudioSettings(settings: Record<string, unknown>): LearnAudioSettings {
  return LearnAudioSettings.safeParse(settings.learnAudio).data ?? defaultSettings
}

/** Кто готовит записи: сервер установки, подключённый компьютер или оба */
export const LearnAudioEngine = z.enum(['server', 'computer', 'both'])
export type LearnAudioEngine = z.infer<typeof LearnAudioEngine>

/**
 * Лежит в настройках сайта отдельным ключом, а не внутри learnAudio: прежняя версия API после
 * отката не узнала бы лишнее поле и сочла бы озвучку выключенной
 */
export function readLearnAudioEngine(settings: Record<string, unknown>): LearnAudioEngine {
  return LearnAudioEngine.safeParse(settings.learnAudioEngine).data ?? 'computer'
}

/** Без engine (вкладка админки прежней версии) место генерации не меняется */
export const LearnAudioSettingsInput = LearnAudioSettings.extend({
  engine: LearnAudioEngine.optional(),
})
export type LearnAudioSettingsInput = z.infer<typeof LearnAudioSettingsInput>

export const LearnAudioKey = z.string().regex(/^[0-9a-f]{64}$/, 'Неверный ключ записи')
export const LearnAudioKeyParams = z.object({ key: LearnAudioKey })
export const LearnAudioSiteKeyParams = LearnAudioKeyParams.extend({ siteId: Uuid() })
export const LearnAudioComputerParams = z.object({ siteId: Uuid(), tokenId: Uuid() })
/** Почему фраза не записалась: запись длиннее предела — поможет только правка текста — или сбой */
export const LearnAudioFailureReason = z.enum(['long', 'failed'])
export type LearnAudioFailureReason = z.infer<typeof LearnAudioFailureReason>
export const LearnAudioFailure = z.strictObject({ reason: LearnAudioFailureReason })
export const LearnAudioQueueQuery = z.object({
  limit: z
    .string()
    .regex(/^[1-9][0-9]{0,2}$/, 'Укажите целое число от 1 до 100')
    .transform(Number)
    .pipe(z.int().min(1).max(learnAudioLimits.queueLimit))
    .default(learnAudioLimits.defaultQueueLimit),
  wait: z
    .string()
    .regex(/^[0-9]{1,2}$/, 'Укажите секунды ожидания')
    .transform(Number)
    .pipe(z.int().max(learnAudioLimits.queueWaitSeconds))
    .default(0),
})

export const LearnAudioPair = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/),
  name: z
    .string()
    .trim()
    .min(1, 'Укажите имя компьютера')
    .max(70, 'Имя компьютера — не длиннее 70 символов')
    .refine(
      (name) => !Array.from(name).some((char) => char.charCodeAt(0) < 32),
      'Имя — одной строкой',
    ),
})

const cabinetAudioPath = '/api/learn/app/audio/'
export const learnAudioUrl = (key: string) => `${cabinetAudioPath}${key}`
export const LearnAudioUrl = z
  .string()
  .refine(
    (url) =>
      url.startsWith(cabinetAudioPath) &&
      LearnAudioKey.safeParse(url.slice(cabinetAudioPath.length)).success,
  )
export const LearnAudioMap = z.object({
  keys: z.record(z.string(), LearnAudioKey),
  urls: z.record(LearnAudioKey, LearnAudioUrl),
})
export type LearnAudioMap = z.infer<typeof LearnAudioMap>

export const LearnAudioStatus = z.object({
  settings: LearnAudioSettings,
  queued: z.int().nonnegative(),
  courses: z.array(
    z.object({
      slug: z.string(),
      title: z.string(),
      ready: z.int().nonnegative(),
      total: z.int().nonnegative(),
    }),
  ),
})

export type LearnAudioPhrase = { language: string; text: string }

export function learnSpeechText(text: string) {
  // Метки говорящих помогают прочесть диалог, но на слух должны остаться только реплики.
  return text.replace(/(^[^\S\r\n]*|[\r\n][^\S\r\n]*|\.\s+)(?:[A-Z][a-z]+:\s*)+/g, '$1')
}

export function normalizeLearnAudioText(text: string) {
  return learnSpeechText(text).normalize('NFC').replace(/\s+/gu, ' ').trim()
}

export function learnAudioPhraseId({ language, text }: LearnAudioPhrase) {
  return JSON.stringify([language.toLowerCase(), normalizeLearnAudioText(text)])
}

export function learnAudioKeyInput(
  phrase: LearnAudioPhrase,
  { voice, speed }: Pick<LearnAudioSettings, 'voice' | 'speed'>,
) {
  return JSON.stringify([
    phrase.language.toLowerCase(),
    voice,
    speed,
    normalizeLearnAudioText(phrase.text),
  ])
}

export function learnDialogueText(lines: readonly { text: string }[]) {
  return lines.map(({ text }) => text).join('\n')
}

function audioPhrases(texts: string[], language: string): LearnAudioPhrase[] {
  const unique = new Set(texts.map(normalizeLearnAudioText).filter(Boolean))
  return [...unique].map((text) => ({ language, text }))
}

export function learnLessonAudioPhrases(
  { blocks }: LearnLessonContent,
  language = learnAudioLanguage,
) {
  const texts: string[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'examples':
      case 'phrases':
        texts.push(...block.props.items.map(([text]) => text))
        break
      case 'vocabulary':
        texts.push(...block.props.items.map(({ word }) => word))
        break
      case 'dialogue':
        texts.push(
          learnDialogueText(block.props.lines),
          ...block.props.lines.map(({ text }) => text),
        )
        break
      case 'exercise': {
        const exercise = block.props
        if (exercise.type === 'listen' || exercise.type === 'dictation') texts.push(exercise.audio)
        if (exercise.type === 'speak') texts.push(exercise.phrase)
        break
      }
    }
  }
  return audioPhrases(texts, language)
}

export function learnPlacementAudioPhrases(bank: LearnPlacementBank) {
  return audioPhrases(
    bank.flatMap(({ audio }) => (audio ? [audio] : [])),
    learnAudioLanguage,
  )
}

export function learnAudioFor(audio: LearnAudioMap | undefined, text: string, language: string) {
  const key = audio?.keys[learnAudioPhraseId({ text, language })]
  return key && audio?.urls[key]
}
