import { DRAFT_CHANGED_CODE, draftVersion, stableJson } from '@averra/schema'
import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { ApiRequestError, messageOf, NetworkError } from '../errors'

/**
 * Состояние черновика на экране: что идёт сейчас и чем кончилось последнее действие. Текст плашки
 * у каждого экрана свой (в *-format.ts), состояние — одно и то же
 */
export type DraftPhase = 'idle' | 'dirty' | 'saving' | 'saved' | 'publishing' | 'conflict' | 'error'

/** Итог под кнопками: тон как у InlineAlert */
export type DraftNotice = { tone: 'success' | 'warning' | 'danger'; text: string }

export type DraftAction = 'save' | 'publish'

/** Проверка формы перед запросом: годный черновик или отказ с текстом и местом для фокуса */
export type DraftPrepared<Body> =
  | { ok: true; body: Body }
  | { ok: false; notice: DraftNotice; focus?: () => void }

/** Итог неудачи: конфликт (черновик или вид поменяли в другом месте) или обычная ошибка */
export type DraftFailure = { conflict: boolean; notice: DraftNotice }

/** Отказ API «черновик изменили в другом месте» (409 draft_changed) */
export const isDraftChanged = (
  error: unknown,
): error is ApiRequestError & { code: typeof DRAFT_CHANGED_CODE } =>
  error instanceof ApiRequestError && error.code === DRAFT_CHANGED_CODE

/** Итог под кнопками при таком отказе: что случилось и что сделать */
export const draftChangedNotice = ({ message }: { message: string }): DraftFailure => ({
  conflict: true,
  notice: {
    tone: 'danger',
    text: `${message}. Загрузите свежую версию — правки на этом экране пропадут, нужное скопируйте заранее`,
  },
})

/**
 * Повтор после потерянного ответа — для экранов без useDraftActions, где версия черновика —
 * отпечаток содержимого (draftVersion): письма, статьи справочника, банк теста, юнит. Свой запрос
 * мог дойти, а ответ потеряться (обрыв связи): тогда в базе ровно отправленное, а следующее
 * сохранение со старой версией получит 409, хотя чужих правок нет. Версию потерянного запроса
 * можно посчитать без чтения — и один раз повторить с ней. Если в базе другое (чужая правка),
 * повтор честно получит тот же 409
 *
 * request(version) — запрос; version — версия для повтора, без неё — та, что на экране
 */
export function useLostSaveRetry() {
  const lost = useRef<string | undefined>(undefined)
  return async function send<T>(
    sent: unknown,
    request: (version?: string) => Promise<T>,
  ): Promise<T> {
    try {
      const result = await request()
      lost.current = undefined
      return result
    } catch (error) {
      if (error instanceof NetworkError) {
        lost.current = draftVersion(sent)
        throw error
      }
      const previous = lost.current
      lost.current = undefined
      if (!isDraftChanged(error) || previous === undefined) throw error
      return request(previous)
    }
  }
}

/** Итог «Загрузить свежую версию»: черновик с сервера заменил правки экрана */
export const freshLoadedNotice: DraftNotice = {
  tone: 'success',
  text: 'Загружена свежая версия черновика',
}

/** Свежий черновик с сервера телом сохранения и как принять его версию (см. DraftOptions.fresh) */
export type FreshDraft<Body> = { body: Body; adoptVersion: () => void }

export type DraftOptions<Body, Saved, Published> = {
  /** Форма не равна черновику на сервере (или он невалидный) */
  unsaved: boolean
  /** Опубликованное не совпадает с черновиком или его ещё нет на сайте */
  unpublished: boolean
  /** Проверка перед сохранением и публикацией; для публикации без правок — та же проверка */
  prepare: (action: DraftAction) => DraftPrepared<Body>
  saveRequest: (body: Body) => Promise<Saved>
  /** Черновик, как его записал API: публикация сверяет именно его */
  savedBody: (saved: Saved) => Body
  /** Публикация. Там, где API сверяет черновик, в него уходит тот, что видел человек */
  publishRequest: (seen: Body) => Promise<Published>
  /** Принять ответ сохранения в экран: кэш, форма */
  onSaved: (saved: Saved) => void | Promise<void>
  onPublished: (published: Published) => void | Promise<void>
  /** Итог сохранения под кнопками; без него итог — сама плашка состояния (редактор страниц) */
  savedNotice?: DraftNotice
  publishedNotice: (seen: Body, published: Published) => DraftNotice
  /** Начало текста ошибки; по умолчанию — «Не удалось сохранить» / «Не удалось опубликовать» */
  failText?: Partial<Record<DraftAction, string>>
  /**
   * Свежий черновик с сервера. Свой запрос мог дойти, а ответ потеряться (обрыв связи): следующее
   * сохранение получит 409 «изменили в другом месте», хотя чужих правок нет. Тогда экран
   * перечитывает черновик, и если он равен телу потерянного запроса, принимает его версию и
   * молча повторяет сохранение. Без fresh — честный конфликт, как раньше
   */
  fresh?: () => Promise<FreshDraft<Body>>
  /**
   * Разбор ошибки API: конфликт, ошибки у полей, перечитывание. undefined — текст по умолчанию
   * «<начало>: <сообщение>»
   */
  onFailure?: (
    error: unknown,
    action: DraftAction,
  ) => DraftFailure | undefined | Promise<DraftFailure | undefined>
}

/** Что экран показывает и какие кнопки доступны: то, что возвращает useDraftActions */
export type DraftControls = {
  phase: DraftPhase
  notice: DraftNotice | undefined
  unsaved: boolean
  unpublished: boolean
  /** Идёт сохранение или публикация: кнопки не срабатывают */
  pending: boolean
  saving: boolean
  publishing: boolean
  /**
   * Сохранить черновик. true — сохранён; без правок ничего не делает. force — сохранить и без
   * правок: «Сохранить мои правки поверх» после конфликта при публикации
   */
  save: (options?: { force?: boolean }) => Promise<boolean>
  /** Опубликовать; несохранённые правки сначала уходят в черновик. true — опубликовано */
  publish: () => Promise<boolean>
  /** Итог действия, который экран показал сам (возврат версии, удаление) */
  notify: (notice: DraftNotice | undefined) => void
  /** Правка формы: итог и ошибка прошлого действия уже не про этот текст */
  clear: () => void
}

const defaultFailText: Record<DraftAction, string> = {
  save: 'Не удалось сохранить',
  publish: 'Не удалось опубликовать',
}

/**
 * Фаза черновика из флагов. Пока что-то идёт — оно и фаза; потом неудача; потом правки; потом
 * «сохранено, но не опубликовано» и «опубликовано»
 */
export function draftPhase(state: {
  unsaved: boolean
  unpublished: boolean
  saving: boolean
  publishing: boolean
  failure?: 'error' | 'conflict' | undefined
}): DraftPhase {
  if (state.saving) return 'saving'
  if (state.publishing) return 'publishing'
  if (state.failure) return state.failure
  if (state.unsaved) return 'dirty'
  return state.unpublished ? 'saved' : 'idle'
}

/**
 * Сохранение и публикация черновика для экрана: общие состояние, итог и ошибки. Экран отдаёт
 * свои проверки и запросы, а что делать с ответом и с отказом — колбэками
 */
export function useDraftActions<Body, Saved, Published>(
  options: DraftOptions<Body, Saved, Published>,
): DraftControls {
  const [notice, setNotice] = useState<DraftNotice>()
  const [failure, setFailure] = useState<'error' | 'conflict'>()
  // Запрос получает только тело: у TanStack второй аргумент — служебный контекст
  const saveMutation = useMutation({ mutationFn: (body: Body) => options.saveRequest(body) })
  // Тело сохранения, на которое не пришёл ответ: запрос мог дойти до API (см. fresh)
  const lost = useRef<{ body: Body } | undefined>(undefined)
  const publishMutation = useMutation({
    mutationFn: (seen: Body) => options.publishRequest(seen),
  })
  const { unsaved, unpublished } = options
  const saving = saveMutation.isPending
  const publishing = publishMutation.isPending
  const pending = saving || publishing

  function refuse(refusal: { notice: DraftNotice; focus?: () => void }) {
    setFailure('error')
    setNotice(refusal.notice)
    refusal.focus?.()
  }

  async function fail(error: unknown, action: DraftAction) {
    const report = (await options.onFailure?.(error, action)) ?? {
      conflict: false,
      notice: {
        tone: 'danger' as const,
        text: `${options.failText?.[action] ?? defaultFailText[action]}: ${messageOf(error)}`,
      },
    }
    setFailure(report.conflict ? 'conflict' : 'error')
    setNotice(report.notice)
  }

  /**
   * Запрос сохранения. Ответа нет (обрыв) — тело запоминается. 409 «изменили» после такого обрыва —
   * сверка со свежим черновиком: он равен потерянному телу — это был свой запрос, сохранение
   * повторяется с его версией
   */
  async function send(body: Body): Promise<Saved> {
    try {
      const saved = await saveMutation.mutateAsync(body)
      lost.current = undefined
      return saved
    } catch (error) {
      if (error instanceof NetworkError) {
        lost.current = { body }
        throw error
      }
      const sent = lost.current
      lost.current = undefined
      if (!isDraftChanged(error) || !sent || !options.fresh) throw error
      const fresh = await options.fresh().catch(() => undefined)
      if (!fresh || stableJson(fresh.body) !== stableJson(sent.body)) throw error
      fresh.adoptVersion()
      return saveMutation.mutateAsync(body)
    }
  }

  /** Сохранить черновик; отказ или ошибка — итог под кнопками, а результат null */
  async function saveDraft(): Promise<Saved | null> {
    const prepared = options.prepare('save')
    if (!prepared.ok) {
      refuse(prepared)
      return null
    }
    try {
      const saved = await send(prepared.body)
      await options.onSaved(saved)
      setFailure(undefined)
      return saved
    } catch (error) {
      await fail(error, 'save')
      return null
    }
  }

  async function save({ force = false }: { force?: boolean } = {}) {
    if (pending || (!unsaved && !force)) return false
    setFailure(undefined)
    setNotice(undefined)
    const saved = await saveDraft()
    if (saved === null) return false
    if (options.savedNotice) setNotice(options.savedNotice)
    return true
  }

  async function publish() {
    if (pending || (!unsaved && !unpublished)) return false
    setFailure(undefined)
    setNotice(undefined)
    let seen: Body
    if (unsaved) {
      // Публикуем то, что только что записал API, а не то, что было в форме
      const saved = await saveDraft()
      if (saved === null) return false
      seen = options.savedBody(saved)
    } else {
      const prepared = options.prepare('publish')
      if (!prepared.ok) {
        refuse(prepared)
        return false
      }
      seen = prepared.body
    }
    try {
      const published = await publishMutation.mutateAsync(seen)
      await options.onPublished(published)
      setFailure(undefined)
      setNotice(options.publishedNotice(seen, published))
      return true
    } catch (error) {
      await fail(error, 'publish')
      return false
    }
  }

  return {
    phase: draftPhase({ unsaved, unpublished, saving, publishing, failure }),
    notice,
    unsaved,
    unpublished,
    pending,
    saving,
    publishing,
    save,
    publish,
    notify: setNotice,
    clear() {
      setFailure(undefined)
      setNotice(undefined)
    },
  }
}
