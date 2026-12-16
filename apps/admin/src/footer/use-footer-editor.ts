import { Footer, sameFooter } from '@averra/schema'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { api } from '../api'
import { keepEditedDuringSave } from '../editor/draft-state'
import {
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { useFormErrors } from '../forms/use-form-errors'
import { adoptFooterLook, isLookConflict, LOOK_CHANGED_NOTICE } from '../header/look-conflict'
import { footerQuery, queryKeys } from '../queries'
import { useReportUnsaved } from '../seo/unsaved'
import { useConfirm } from '../ui/Confirm'

type Options = {
  siteId: string
  /** Черновик подвала с сервера */
  draft: Footer
  /** Версия черновика с сервера (draft-version.ts) */
  version: string
  /** Подвал не на сайте (или на сайте не то, что в черновике): «Опубликовать» нужна и без правок */
  unpublished: boolean
  /** Ошибка у поля: открыть вкладку «Подвал» и перевести фокус на поле */
  onFieldError: (name: string) => void
}

/**
 * Форма подвала на экране «Шапка и подвал»: правки, сохранение черновика, публикация и «Убрать с
 * сайта». У подвала своя публикация — отдельная от шапки, как и на сервере. Сохранение и публикация
 * общие (useDraftActions), здесь форма и «Убрать с сайта»
 */
export function useFooterEditor({
  siteId,
  draft,
  version: serverVersion,
  unpublished,
  onFieldError,
}: Options) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Footer>(draft)
  // Версия черновика, на котором стоят правки формы, — как на экране «Тема»
  const version = useRef(serverVersion)
  // Черновик сменился на сервере (сохранили в другой вкладке): форма без правок берёт новый
  const [base, setBase] = useState(draft)
  if (!sameFooter(base, draft)) {
    setBase(draft)
    const current = Footer.safeParse(form)
    if (current.success && sameFooter(current.data, base)) {
      setForm(draft)
      version.current = serverVersion
    }
  }
  const parsed = Footer.safeParse(form)
  const errors = useFormErrors(zodFieldErrors(parsed.error))
  const unsaved = !parsed.success || !sameFooter(parsed.data, draft)
  useReportUnsaved(unsaved)
  // Пока текст недописан, предпросмотр показывает последний целый подвал
  const shown = useRef(draft)
  if (parsed.success) shown.current = parsed.data

  const updateCache = (state: object) =>
    queryClient.setQueryData(queryKeys.footer(siteId), (current) =>
      current ? { ...current, ...state } : current,
    )

  const confirm = useConfirm()
  const takeDown = useMutation({
    mutationFn: async () => {
      const res = await api.sites[':siteId'].footer.$delete({ param: { siteId } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
  })

  // Форма, которую отправили: поля, набранные во время запроса, ответ не перезапишет
  const sent = useRef(form)
  const adopt = (next: Footer) =>
    setForm((current) => keepEditedDuringSave(sent.current, current, next))

  const actions = useDraftActions({
    unsaved,
    unpublished,
    prepare() {
      sent.current = form
      if (parsed.success) return { ok: true, body: parsed.data }
      errors.attempt()
      const first = Object.keys(zodFieldErrors(parsed.error))[0]
      return {
        ok: false,
        notice: { tone: 'danger', text: 'Подвал не сохранить: поправьте отмеченные поля' },
        focus: () => {
          if (first) onFieldError(first)
        },
      }
    },
    async saveRequest(body) {
      const res = await api.sites[':siteId'].footer.$put({
        param: { siteId },
        query: { version: version.current },
        json: body,
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    savedBody: (saved) => saved.draft,
    async publishRequest() {
      const res = await api.sites[':siteId'].footer.publish.$post({
        param: { siteId },
        query: { version: version.current },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async fresh() {
      const next = await queryClient.fetchQuery({ ...footerQuery(siteId), staleTime: 0 })
      return {
        body: next.draft,
        adoptVersion: () => {
          version.current = next.version
        },
      }
    },
    onSaved(saved) {
      version.current = saved.version
      updateCache(saved)
      adopt(saved.draft)
      errors.reset()
    },
    async onPublished(published) {
      version.current = published.version
      await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, 'footer') })
      updateCache(published)
      adopt(published.draft)
      await queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) })
    },
    savedNotice: {
      tone: 'success',
      text: 'Подвал сохранён. На сайте он появится после публикации',
    },
    publishedNotice: () => ({
      tone: 'success',
      text: 'Подвал опубликован. Сайт пересобирается — через минуту он будет на всех страницах',
    }),
    async onFailure(error) {
      if (isDraftChanged(error)) return draftChangedNotice(error)
      // Владелец поменял вид, пока экран был открыт: берём новый вид, тексты остаются. Черновик с
      // новым видом человек видит на экране — правки дальше идут от его версии
      if (isLookConflict(error)) {
        try {
          const fresh = await queryClient.fetchQuery({ ...footerQuery(siteId), staleTime: 0 })
          setForm((current) => adoptFooterLook(current, fresh.draft))
          version.current = fresh.version
          return { conflict: true, notice: { tone: 'danger', text: LOOK_CHANGED_NOTICE } }
        } catch (reload) {
          return {
            conflict: false,
            notice: { tone: 'danger', text: `Не удалось обновить экран: ${messageOf(reload)}` },
          }
        }
      }
      if (error instanceof ApiRequestError && error.issues.length > 0) {
        const fieldErrors = issueFieldErrors(error.issues)
        errors.showServerErrors(fieldErrors)
        const first = Object.keys(fieldErrors)[0]
        if (first) onFieldError(first)
      }
      return undefined
    },
  })

  // Черновик с сервера вместо формы: после возврата из истории и по «Загрузить свежую версию»
  const [reloading, setReloading] = useState(false)
  async function reload() {
    setReloading(true)
    try {
      const next = await queryClient.fetchQuery({ ...footerQuery(siteId), staleTime: 0 })
      setForm(next.draft)
      version.current = next.version
      errors.reset()
      actions.clear()
      return true
    } catch (error) {
      actions.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
      return false
    } finally {
      setReloading(false)
    }
  }

  return {
    ...actions,
    // «Убрать с сайта» и загрузка свежей версии тоже занимают кнопки подвала
    pending: actions.pending || takeDown.isPending || reloading,
    takingDown: takeDown.isPending,
    reloading,
    form,
    errors: errors.errors,
    shown: shown.current,
    /** Версия черновика, на котором стоят правки, — для возврата из истории */
    version: () => version.current,
    reload,

    async loadFresh() {
      if (await reload()) actions.notify(freshLoadedNotice)
    },

    change(next: Footer, field?: string) {
      setForm(next)
      actions.clear()
      if (field) errors.clearServerError(field)
    },

    /** Убрать подвал с сайта: внизу страниц снова только ссылки на документы */
    async takeDown() {
      const yes = await confirm({
        title: 'Убрать подвал со всех страниц сайта?',
        description: 'Внизу останутся ссылки на документы, настройки — черновиком.',
        confirmLabel: 'Убрать подвал',
        cancelLabel: 'Оставить',
      })
      if (!yes) return
      actions.clear()
      try {
        updateCache(await takeDown.mutateAsync())
        await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, 'footer') })
        actions.notify({ tone: 'success', text: 'Подвал убрали с сайта. Сайт пересобирается' })
        await queryClient.invalidateQueries({ queryKey: queryKeys.build(siteId) })
      } catch (error) {
        actions.notify({ tone: 'danger', text: `Не удалось убрать подвал: ${messageOf(error)}` })
      }
    },
  }
}

export type FooterEditor = ReturnType<typeof useFooterEditor>
