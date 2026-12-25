import { countRu } from '../format/plural'
import { formatDateTime } from '../pages-format'
import type { StatusTone } from '../ui/StatusPill'
import type { AudioComputer, AudioStatus } from './audio-api'

export type AudioServer = NonNullable<AudioStatus['server']>

const number = new Intl.NumberFormat('ru-RU')
const phrases = (count: number) => countRu(count, ['фраза', 'фразы', 'фраз'])

/** API называет токен «Озвучка: <компьютер>», чтобы он узнавался в общем списке токенов */
export const computerName = (name: string) => name.replace(/^Озвучка: /, '')

// Коннектор спрашивает очередь каждые 20 секунд, при сбое — раз в 30
const ONLINE_MS = 90_000
export const isOnline = ({ lastUsedAt }: Pick<AudioComputer, 'lastUsedAt'>) =>
  Boolean(lastUsedAt) && Date.now() - Date.parse(String(lastUsedAt)) < ONLINE_MS

function timeLeft(seconds: number | undefined) {
  if (seconds === undefined) return ''
  const minutes = Math.round(seconds / 60)
  if (minutes <= 1) return ', осталось около минуты'
  if (minutes < 60) return `, осталось около ${countRu(minutes, ['минуты', 'минут', 'минут'])}`
  return `, осталось около ${countRu(Math.round(minutes / 60), ['часа', 'часов', 'часов'])}`
}

/** Заголовок и пометка карточки готовности: сколько записано и кто записывает сейчас */
export function audioReadiness(
  data: Pick<
    AudioStatus,
    | 'settings'
    | 'engine'
    | 'total'
    | 'ready'
    | 'queued'
    | 'failed'
    | 'workers'
    | 'secondsLeft'
    | 'server'
  >,
  computers: readonly AudioComputer[],
) {
  if (!data.settings.enabled)
    return { title: 'Озвучка выключена', note: 'В уроках звучит голос браузера' }
  if (!data.total) return { title: 'Фраз для озвучки пока нет', note: '' }
  const title = `Готово ${number.format(data.ready)} из ${number.format(data.total)} фраз`
  if (!data.queued) return { title, note: 'Все фразы записаны' }

  const names = data.workers.flatMap((worker) => {
    if (worker === 'server') return ['сервер']
    const computer = computers.find(({ id }) => id === worker)
    return computer ? [`«${computerName(computer.name)}»`] : []
  })
  if (names.length)
    return {
      title,
      note: `${names.length > 1 ? 'Записывают' : 'Записывает'} ${names.join(' и ')}${timeLeft(data.secondsLeft)}`,
    }
  // Ждать нечего: оставшиеся фразы не записались, их показывает список ниже
  if (data.failed.total >= data.queued) return { title, note: 'Есть фразы, которые не записались' }
  const online = computers.some(isOnline)
  if (data.engine !== 'server' && online) return { title, note: 'Скоро начнётся запись' }
  if (data.engine === 'computer')
    return {
      title,
      note: computers.length ? 'Ждём, когда включат компьютер' : 'Подключите компьютер',
    }
  if (data.server?.state === 'ready') return { title, note: 'Скоро начнётся запись' }
  return { title, note: 'Сервер сейчас не записывает' }
}

/** Карточка «Сервер»: состояние словами, что это значит и что сделать */
export function audioServerView(
  server: AudioServer,
  queued: number,
): { status: string; tone: StatusTone; text: string; hint: string; command?: string } {
  const { cpus, memoryGb, freeDiskGb } = server
  switch (server.state) {
    case 'unfit': {
      const [problem] = server.problems
      return {
        status: 'Не подходит',
        tone: 'warning',
        text:
          problem === 'memory'
            ? `Не хватает памяти: на сервере ${memoryGb} ГБ, для озвучки нужно 4 ГБ. Сайт мог бы зависать при публикации.`
            : problem === 'disk'
              ? `Не хватает места: на диске свободно ${freeDiskGb ?? 0} ГБ, для озвучки нужно 3 ГБ.`
              : `Процессор слишком медленный: пробная фраза заняла ${seconds(server.trialMs)}. Озвучка мешала бы сайту.`,
        hint:
          problem === 'disk'
            ? 'Освободите место или подключите компьютер: голос будет готовить он.'
            : problem === 'slow'
              ? 'Через полчаса проверим ещё раз. Не хочется ждать — подключите компьютер: голос будет готовить он.'
              : 'Подключите компьютер: голос будет готовить он.',
      }
    }
    case 'missing':
      return {
        status: 'Не установлена',
        tone: 'neutral',
        text: 'Сервер подходит. Осталось поставить озвучку: она займёт около 1 ГБ на диске.',
        hint: 'Выполните на сервере в папке установки:',
        command: './averra.sh voice on',
      }
    case 'checking':
      return {
        status: 'Проверяю',
        tone: 'neutral',
        text: 'Смотрю процессор, память и диск, записываю пробную фразу.',
        hint: 'Обычно это меньше минуты.',
      }
    case 'down':
      return {
        status: 'Остановилась',
        tone: 'warning',
        text: `Озвучка на сервере не отвечает${server.downSince ? ` с ${isToday(server.downSince) ? clock.format(new Date(server.downSince)) : formatDateTime(server.downSince)}` : ''}.${
          queued ? ` В очереди ${phrases(queued)}.` : ''
        }`,
        hint: 'Готовые записи в уроках работают. Для остальных фраз звучит голос браузера.',
      }
    case 'ready': {
      const disk = freeDiskGb === undefined ? '' : `, свободно ${freeDiskGb} ГБ`
      return {
        status: 'Работает',
        tone: 'success',
        text: `${countRu(cpus, ['ядро', 'ядра', 'ядер'])}, ${memoryGb} ГБ памяти${disk}. Пробная фраза заняла ${seconds(server.trialMs)}.`,
        hint: server.checkedAt
          ? `Проверка прошла ${isToday(server.checkedAt) ? `сегодня в ${clock.format(new Date(server.checkedAt))}` : formatDateTime(server.checkedAt)}.`
          : '',
      }
    }
  }
}

const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 })
function seconds(ms = 0) {
  const value = Math.round(ms / 100) / 10
  return Number.isInteger(value)
    ? countRu(value, ['секунду', 'секунды', 'секунд'])
    : `${decimal.format(value)} секунды`
}

const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' })
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString()
