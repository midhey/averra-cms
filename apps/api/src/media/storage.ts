// Только типы и чистые функции: этот файл импортируют маршруты, а их типы читает админка.
// Реализация на диске — в disk-storage.ts, её подключают index.ts и testing.ts

/**
 * Хранилище файлов медиатеки. Сейчас это папка на диске, потом будет S3: маршруты знают
 * только этот интерфейс. Ключи строит mediaKey — из id и имени, которое составил сервер
 */
export type MediaStorage = {
  put(key: string, data: Uint8Array): Promise<void>
  /** undefined — такого файла нет */
  get(key: string): Promise<Uint8Array | undefined>
  /** Отсутствующие файлы не ошибка: удаление должно доходить до конца */
  remove(keys: readonly string[]): Promise<void>
  /** Ключи всех записей озвучки сайта */
  learnAudioFiles(siteId: string): Promise<string[]>
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/**
 * Имя файла внутри папки картинки: 480.avif, original.jpg, а у SVG — единственный очищенный
 * image.svg. Его составляет сервер
 */
export const SVG_FILE = 'image.svg'
const FILE_NAME = String.raw`(?:(?:original|\d{1,5})\.(?:avif|webp|jpg|png)|image\.svg)`

/** Полный ключ: <siteId>/<mediaId>/<файл>. Ничего, кроме этого, хранилище не примет */
export const MEDIA_KEY = new RegExp(`^${UUID}/${UUID}/${FILE_NAME}$`)
export const LEARN_AUDIO_FILE_KEY = new RegExp(`^learn-audio/${UUID}/[0-9a-f]{64}\\.(?:ogg|mp3)$`)

/**
 * Ключ файла в хранилище. Все части — из базы и от сервера, а не из запроса, и всё равно
 * проверяются: ошибка выше не должна превратиться в запись за пределами папки медиатеки
 */
export function mediaKey(siteId: string, mediaId: string, file: string) {
  const key = `${siteId}/${mediaId}/${file}`
  if (!MEDIA_KEY.test(key)) throw new Error(`Недопустимый ключ файла медиатеки: ${key}`)
  return key
}

export function learnAudioFileKey(
  siteId: string,
  key: string,
  mimeType: 'audio/ogg' | 'audio/mpeg',
) {
  const file = `learn-audio/${siteId}/${key}.${mimeType === 'audio/ogg' ? 'ogg' : 'mp3'}`
  if (!LEARN_AUDIO_FILE_KEY.test(file)) throw new Error('Недопустимый ключ записи озвучки')
  return file
}
