import type { QueryKey } from '@tanstack/react-query'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import type { ZodType } from 'zod'
import { keepEditedDuringSave } from '../editor/draft-state'
import { useRestoringRevision } from '../editor/SiteHistory'
import {
  type DraftNotice,
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, messageOf } from '../errors'
import { type FieldErrors, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { useFormErrors } from '../forms/use-form-errors'
import { queryKeys } from '../queries'
import { useReportUnsaved } from '../seo/unsaved'
import { type ConfirmOptions, useConfirm } from '../ui/Confirm'
import { isLookConflict, LOOK_CHANGED_NOTICE } from './look-conflict'

/** Черновик шапки или подвала и его версия (draft-version.ts) */
type ChromeDraft<Body> = { draft: Body; version: string }

/** Чем шапка и подвал отличаются друг от друга: данные, запросы и слова. Поведение формы — одно */
export type ChromePart<Body extends object, State extends ChromeDraft<Body>> = {
  place: 'header' | 'footer'
  schema: ZodType<Body>
  same: (a: Body, b: Body) => boolean
  /** Вид — с сервера, тексты — свои; сменился ли только вид (look-conflict.ts) */
  adoptLook: (form: Body, fresh: Body) => Body
  onlyLookChanged: (seen: Body, fresh: Body) => boolean
  queryKey: (siteId: string) => QueryKey
  /** Свежее состояние мимо кэша */
  read: (siteId: string) => Promise<State>
  save: (siteId: string, version: string, body: Body) => Promise<State>
  publish: (siteId: string, version: string) => Promise<State>
  remove: (siteId: string) => Promise<object>
  /** Поле, у которого показать ошибку API: у составных полей путь ошибки уже, чем поле */
  errorPath?: (path: string) => string
  words: {
    invalid: string
    saved: string
    published: string
    changed: string
    takeDown: ConfirmOptions
    takenDown: string
    takeDownFailed: string
  }
}

export type ChromeEditorOptions<Body> = {
  siteId: string
  /** Черновик с сервера */
  draft: Body
  /** Версия черновика с сервера (draft-version.ts) */
  version: string
  /** На сайте не то, что в черновике, или вовсе ничего: «Опубликовать» нужна и без правок */
  unpublished: boolean
  /** Ошибка у поля: открыть его вкладку и перевести фокус на него */
  onFieldError: (path: string) => void
}

/**
 * Форма шапки или подвала на экране «Шапка и подвал»: правки, сохранение черновика, публикация,
 * «Убрать с сайта» и загрузка свежей версии. У шапки и подвала своя публикация — отдельная, как и на
 * сервере, — но правила одни, поэтому и код один. Сохранение и публикация общие (useDraftActions)
 */
export function useChromeEditor<Body extends object, State extends ChromeDraft<Body>>(
  part: ChromePart<Body, State>,
  { siteId, draft, version: serverVersion, unpublished, onFieldError }: ChromeEditorOptions<Body>,
) {
  const { schema, same, words } = part
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Body>(draft)
  // Черновик, на котором стоят правки формы, и его версия: её сверяют сохранение и публикация
  const seen = useRef<ChromeDraft<Body>>({ version: serverVersion, draft })
  // Черновик сменился на сервере (сохранили в другой вкладке): форма без правок берёт новый,
  // правки человека не трогаем — как на экране «Тема»
  const [base, setBase] = useState(draft)
  if (!same(base, draft)) {
    setBase(draft)
    const current = schema.safeParse(form)
    // Свой ответ уже принят в take: сравнивать ввод с прежней базой больше нельзя.
    if (!same(seen.current.draft, draft) && current.success && same(current.data, base)) {
      setForm(draft)
      seen.current = { version: serverVersion, draft }
    }
  }
  const parsed = schema.safeParse(form)
  const errors = useFormErrors(zodFieldErrors(parsed.error))
  const unsaved = !parsed.success || !same(parsed.data, draft)
  useReportUnsaved(unsaved)
  // Пока текст недописан, предпросмотр показывает последний целый черновик
  const shown = useRef(draft)
  if (parsed.success) shown.current = parsed.data

  const updateCache = (state: object) =>
    queryClient.setQueryData<object>(part.queryKey(siteId), (current) =>
      current ? { ...current, ...state } : current,
    )
  /**
   * Форма теперь стоит на этом черновике. Версию и кэш меняем только вместе: «есть ли правки» экран
   * считает по кэшу, а публикует версию, — разойдись они, на сайт ушло бы не то, что в форме
   */
  const take = (state: State) => {
    seen.current = { version: state.version, draft: state.draft }
    updateCache(state)
  }
  /** На сайте другое: история, экран и плашка сборки */
  const siteChanged = async (state: object) => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, part.place) })
    updateCache(state)
  }
  const buildStarted = () => queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) })

  const confirm = useConfirm()
  const takeDown = useMutation({ mutationFn: () => part.remove(siteId) })

  const focusFirst = (fieldErrors: FieldErrors) => {
    const first = Object.keys(fieldErrors)[0]
    if (first) onFieldError(first)
  }
  /** Ошибки у полей из ответа API: поля подсвечены, фокус на первом */
  const showIssues = (error: unknown) => {
    if (!(error instanceof ApiRequestError) || error.issues.length === 0) return
    const { errorPath = (path: string) => path } = part
    const fieldErrors = Object.fromEntries(
      Object.entries(issueFieldErrors(error.issues)).map(([path, text]) => [errorPath(path), text]),
    )
    errors.showServerErrors(fieldErrors)
    focusFirst(fieldErrors)
  }

  // Форма, которую отправили: поля, набранные во время запроса, ответ не перезапишет
  const sent = useRef(form)
  const adopt = (next: Body) =>
    setForm((current) => keepEditedDuringSave(sent.current, current, next))
  const danger = (text: string): DraftNotice => ({ tone: 'danger', text })

  const actions = useDraftActions<Body, State, State>({
    unsaved,
    unpublished,
    prepare() {
      sent.current = form
      if (parsed.success) return { ok: true, body: parsed.data }
      errors.attempt()
      return {
        ok: false,
        notice: danger(words.invalid),
        focus: () => focusFirst(zodFieldErrors(parsed.error)),
      }
    },
    saveRequest: (body) => part.save(siteId, seen.current.version, body),
    savedBody: (saved) => saved.draft,
    // Публикуется черновик той версии, что видел человек: меню, которое за это время сохранил
    // агент, на сайт без просмотра не уйдёт
    publishRequest: () => part.publish(siteId, seen.current.version),
    async fresh() {
      const state = await part.read(siteId)
      return { body: state.draft, adoptVersion: () => take(state) }
    },
    onSaved(saved) {
      take(saved)
      adopt(saved.draft)
      errors.reset()
    },
    async onPublished(published) {
      seen.current = { version: published.version, draft: published.draft }
      await siteChanged(published)
      adopt(published.draft)
      await buildStarted()
    },
    savedNotice: { tone: 'success', text: words.saved },
    publishedNotice: () => ({ tone: 'success', text: words.published }),
    async onFailure(error, action) {
      if (isDraftChanged(error)) return draftChangedNotice(error)
      // Владелец поменял вид, пока экран был открыт: берём новый вид, тексты остаются. Черновик с
      // новым видом человек видит на экране — правки дальше идут от его версии. У публикации тот же
      // код значит другое (новый вид публикует владелец) — там показываем причину из ответа
      if (action === 'save' && isLookConflict(error)) {
        try {
          const fresh = await part.read(siteId)
          // Вместе с видом сменились и тексты: форма затёрла бы их — это обычный конфликт
          if (!part.onlyLookChanged(seen.current.draft, fresh.draft)) {
            return draftChangedNotice({ message: words.changed })
          }
          setForm((current) => part.adoptLook(current, fresh.draft))
          take(fresh)
          return { conflict: true, notice: danger(LOOK_CHANGED_NOTICE) }
        } catch (reload) {
          return {
            conflict: false,
            notice: danger(`Не удалось обновить экран: ${messageOf(reload)}`),
          }
        }
      }
      showIssues(error)
      return undefined
    },
  })

  // Черновик с сервера вместо формы: после возврата из истории и по «Загрузить свежую версию».
  // true — загружен; сбой — итог под кнопками
  const [reloading, setReloading] = useState(false)
  const restoring = useRestoringRevision(siteId, part.place)
  async function reload() {
    setReloading(true)
    try {
      const state = await part.read(siteId)
      setForm(state.draft)
      take(state)
      errors.reset()
      actions.clear()
      return true
    } catch (error) {
      actions.notify(danger(`Не удалось загрузить: ${messageOf(error)}`))
      return false
    } finally {
      setReloading(false)
    }
  }

  return {
    ...actions,
    // «Убрать с сайта» и загрузка свежей версии тоже занимают кнопки
    pending: actions.pending || takeDown.isPending || reloading,
    takingDown: takeDown.isPending,
    reloading,
    /** Форму вот-вот заменит версия из истории или свежий черновик: поля закрыты */
    locked: restoring || reloading,
    form,
    errors: errors.errors,
    clearError: errors.clearServerError,
    /** Номера пунктов сдвинулись: прежние ошибки сервера встали бы не к тем */
    clearErrors: () => errors.showServerErrors({}),
    shown: shown.current,
    /** Версия черновика, на котором стоят правки, — для возврата из истории */
    version: () => seen.current.version,
    reload,

    async loadFresh() {
      if (await reload()) actions.notify(freshLoadedNotice)
    },

    change(next: Body, field?: string) {
      setForm(next)
      actions.clear()
      if (field) errors.clearServerError(field)
    },

    /** Убрать с сайта: настройки остаются черновиком, их можно опубликовать снова */
    async takeDown() {
      if (!(await confirm(words.takeDown))) return
      actions.clear()
      try {
        await siteChanged(await takeDown.mutateAsync())
        actions.notify({ tone: 'success', text: words.takenDown })
        await buildStarted()
      } catch (error) {
        showIssues(error)
        actions.notify(danger(`${words.takeDownFailed}: ${messageOf(error)}`))
      }
    },
  }
}
