import { LeadSettings, settingsVersion } from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { api } from '../api'
import { SettingsConflict } from '../editor/SettingsConflict'
import { isDraftChanged } from '../editor/use-draft-save'
import { useSettingsDraft } from '../editor/use-settings-draft'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { firstInvalidField, issueFieldErrors, zodFieldErrors } from '../forms/field-errors'
import { focusField, useFormErrors } from '../forms/use-form-errors'
import { leadSettingsQuery, queryKeys } from '../queries'
import { useReportUnsaved } from '../seo/unsaved'
import { Button } from '../ui/Button'
import { TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { FormActions, formClassName, mutedClassName, Section } from '../ui/Screen'
import { Switch } from '../ui/Switch'

type Notice = { kind: 'done' | 'error'; text: string }

const fieldOrder = ['retentionDays']

/**
 * Настройки заявок сайта: сколько хранить и письмо посетителю. Куда уходят уведомления о заявках —
 * в разделе «Уведомления» (почта и Telegram)
 */
export function LeadSettingsSection({ siteId, id }: { siteId: string; id?: string }) {
  const { data: saved } = useSuspenseQuery(leadSettingsQuery(siteId))
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const { base, draft, edit, reset, settle } = useSettingsDraft(saved, (settings) => ({
    ...settings,
    retentionDays: String(settings.retentionDays),
  }))
  const { retentionDays, confirmToVisitor } = draft
  const [notice, setNotice] = useState<Notice>()

  const parsed = LeadSettings.safeParse({
    retentionDays: Number(retentionDays),
    confirmToVisitor,
  })
  const form = useFormErrors(zodFieldErrors(parsed.error))
  // Правки, которых нет на сервере: уход с ними спрашивает, «Сохранить» без них выключена
  const unsaved =
    retentionDays !== String(base.retentionDays) || confirmToVisitor !== base.confirmToVisitor
  useReportUnsaved(unsaved)

  const save = useMutation({
    mutationFn: async ({
      body,
      from,
    }: {
      body: LeadSettings
      from: LeadSettings
      sent: typeof draft
    }) => {
      const res = await api.sites[':siteId'].leads.settings.$put({
        param: { siteId },
        query: { version: settingsVersion(from, Object.keys(body)) },
        json: body,
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async (settings, { sent }) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.leadSettings(siteId) })
      queryClient.setQueryData(queryKeys.leadSettings(siteId), settings)
      settle(settings, sent)
      await queryClient.invalidateQueries({ queryKey: queryKeys.leads(siteId) })
      setNotice({ kind: 'done', text: 'Настройки заявок сохранены' })
    },
    onError: (error) => {
      if (error instanceof ApiRequestError && error.issues.length > 0) {
        form.showServerErrors(issueFieldErrors(error.issues))
      } else if (!isDraftChanged(error)) {
        setNotice({ kind: 'error', text: `Не удалось сохранить: ${messageOf(error)}` })
      }
    },
  })

  function submit(from = base) {
    form.attempt()
    setNotice(undefined)
    if (!parsed.success) {
      focusField(formRef.current, firstInvalidField(fieldOrder, zodFieldErrors(parsed.error)))
      return
    }
    save.mutate({ body: parsed.data, from, sent: draft })
  }

  return (
    <Section
      id={id}
      title="Заявки"
      description="Сколько хранить заявки и подтверждать ли посетителю: в заявках персональные данные посетителей."
      card
    >
      <p className={mutedClassName}>
        Куда приходят уведомления о новых заявках — почта и Telegram —{' '}
        <Link to="/notifications">в разделе «Уведомления»</Link>.
      </p>
      <form
        ref={formRef}
        aria-label="Настройки заявок"
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          if (unsaved) submit()
        }}
        noValidate
      >
        <TextInput
          label="Хранить заявки, дней"
          name="retentionDays"
          inputMode="numeric"
          value={retentionDays}
          onChange={(event) => {
            edit({ retentionDays: event.target.value })
            form.clearServerError('retentionDays')
          }}
          error={form.errors.retentionDays}
          hint="От 7 до 1825. Старые заявки удаляются сами: в них персональные данные посетителей"
        />
        <Switch
          name="confirmToVisitor"
          checked={confirmToVisitor}
          onChange={(event) => edit({ confirmToVisitor: event.target.checked })}
          label="Отправлять посетителю письмо «Заявка получена»"
          hint="Если он оставил почту. Текст постоянный, без того, что он ввёл; не чаще раза в сутки на адрес"
        />
        {notice?.kind === 'error' && <InlineAlert tone="danger">{notice.text}</InlineAlert>}
        <SettingsConflict
          error={unsaved ? save.error : undefined}
          busy={save.isPending}
          load={() => queryClient.fetchQuery({ ...leadSettingsQuery(siteId), staleTime: 0 })}
          onFresh={() => {
            reset()
            form.reset()
            save.reset()
          }}
          onOverwrite={submit}
        />
        <FormActions>
          <Button
            type="submit"
            variant="primary"
            loading={save.isPending}
            aria-disabled={!unsaved ? true : undefined}
          >
            Сохранить настройки
          </Button>
        </FormActions>
        {notice?.kind === 'done' && (
          <InlineAlert tone="success" live>
            {notice.text}
          </InlineAlert>
        )}
      </form>
    </Section>
  )
}
