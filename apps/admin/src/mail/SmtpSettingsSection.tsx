import { CurrentPassword, MailAddress, MailSettingsFields, smtpModes } from '@averra/schema'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { api } from '../api'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import {
  type FieldErrors,
  firstInvalidField,
  issueFieldErrors,
  zodFieldErrors,
} from '../forms/field-errors'
import { focusField } from '../forms/use-form-errors'
import { formatDateTime } from '../pages-format'
import { meQuery, queryKeys } from '../queries'
import { useReportUnsaved } from '../seo/unsaved'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { TextInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { Facts, FormActions, formClassName, mutedClassName, Section } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import styles from './SmtpSettingsSection.module.scss'
import {
  checkedFingerprint,
  formOf,
  keepEdits,
  passwordHint,
  passwordStateLabel,
  type SmtpForm,
  type SmtpView,
  settingsOf,
  smtpModeLabel,
  smtpStepTitle,
  sourceLabel,
} from './smtp-format'

/**
 * Настройки SMTP на экране «Почта». Окружение главнее админки, а без ключа шифрования пароль
 * хранить негде: тогда — только чтение и объяснение. Иначе форма: проверить подключение
 * по ещё не сохранённым настройкам и сохранить с паролем владельца. Пароля SMTP API не отдаёт,
 * и в форму он не возвращается: после сохранения поле пустое, рядом — «задан»
 */
export function SmtpSettingsSection({ smtp }: { smtp: SmtpView }) {
  const [notice, setNotice] = useState<string>()
  const noticeRef = useRef<HTMLDivElement>(null)

  // Фокус — на итог. Но не из поля: пока шёл запрос, человек мог продолжить печатать
  useEffect(() => {
    if (notice && !document.activeElement?.matches('input')) noticeRef.current?.focus()
  }, [notice])

  return (
    <Section title="Настройки SMTP" card>
      <p className={mutedClassName}>{sourceLabel(smtp)}</p>
      {!smtp.editable && smtp.settings && <SavedSettings smtp={smtp} />}
      {smtp.source === 'database' && smtp.settings?.updatedAt && (
        <p className={mutedClassName}>
          Сохранено {formatDateTime(smtp.settings.updatedAt)}
          {smtp.settings.updatedBy && `, ${smtp.settings.updatedBy}`}
        </p>
      )}
      {smtp.lock && <InlineAlert tone="info">{smtp.lock.message}</InlineAlert>}
      {smtp.editable && smtp.key === 'dev' && (
        <InlineAlert tone="warning">
          Ключ шифрования учебный (pnpm dev): он лежит в репозитории, поэтому пароль в базе
          разработки защищён только для вида. Настоящий пароль от почты здесь не вводите.
        </InlineAlert>
      )}
      {smtp.editable && (
        <SmtpSettingsForm smtp={smtp} onStart={() => setNotice(undefined)} onDone={setNotice} />
      )}
      {notice && (
        <InlineAlert ref={noticeRef} tone="success" live focusable>
          {notice}
        </InlineAlert>
      )}
    </Section>
  )
}

/** Что сохранено сейчас: без пароля, только его состояние */
function SavedSettings({ smtp }: { smtp: SmtpView }) {
  const settings = smtp.settings
  if (!settings) return null
  const rows: [string, string][] = [
    ['Сервер', `${settings.host}:${settings.port}`],
    ['Шифрование', smtpModeLabel(settings.port)],
    ['Логин', settings.user],
    ['Пароль', passwordStateLabel(settings, smtp.source)],
    ['Отправитель', `${settings.fromName} <${settings.fromAddress}>`],
  ]
  return <Facts label="Сохранённые настройки SMTP" items={rows} />
}

type CheckResult = {
  ok: boolean
  steps: { step: string; ok: boolean; message: string }[]
  checkToken: string | null
  /** Для каких значений формы: правка после проверки делает итог чужим */
  fingerprint: string
  to: string
}

const fieldOrder = ['host', 'port', 'security', 'user', 'password', 'fromAddress', 'fromName']

type Attempts = { check?: boolean; save?: boolean; remove?: boolean }

/** С чем сохраняем: итог успешной проверки этих настроек или явное «Сохранить без проверки» */
type SaveProof = { checkToken: string } | { skipCheck: true }

function SmtpSettingsForm({
  smtp,
  onStart,
  onDone,
}: {
  smtp: SmtpView
  /** Человек начал новое действие: прежнее «сохранено» больше не про него */
  onStart: () => void
  onDone: (notice: string) => void
}) {
  const queryClient = useQueryClient()
  const formRef = useRef<HTMLFormElement>(null)
  const headingId = useId()
  const { data: me } = useQuery(meQuery())
  // Настройки, от которых идёт правка: свежие с сервера набранное не затирают
  const [base, setBase] = useState(smtp.settings)
  const [form, setForm] = useState<SmtpForm>(() => formOf(base))
  const [to, setTo] = useState(me?.email ?? '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [checked, setChecked] = useState<CheckResult>()
  // Ошибки схемы видны только после попытки — и только те, что нужны этому действию
  const [attempted, setAttempted] = useState<Attempts>({})
  const [serverErrors, setServerErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string>()

  const settings = settingsOf(form)
  const fieldsParsed = MailSettingsFields.safeParse(settings)
  const toParsed = MailAddress.safeParse(to)
  const currentParsed = CurrentPassword.safeParse(currentPassword)
  const errors: FieldErrors = {
    ...serverErrors,
    ...(attempted.check || attempted.save ? zodFieldErrors(fieldsParsed.error) : {}),
    ...(attempted.check && !toParsed.success
      ? { to: toParsed.error.issues[0]?.message ?? 'Нужен адрес почты' }
      : {}),
    ...((attempted.save || attempted.remove) && !currentParsed.success
      ? { currentPassword: currentParsed.error.issues[0]?.message ?? 'Введите пароль' }
      : {}),
  }
  // Правки, которых нет на сервере (или набранный пароль): уход с ними спрашивает, как везде
  const unsaved =
    form.password !== '' || JSON.stringify(settings) !== JSON.stringify(settingsOf(formOf(base)))
  useReportUnsaved(unsaved)
  // Даже при тех же открытых полях в другом окне могли заменить сохранённый пароль.
  const fingerprint = JSON.stringify([smtp.settings?.updatedAt, checkedFingerprint(form, to)])
  const checkIsFresh = checked?.ok === true && checked.fingerprint === fingerprint

  function update<K extends keyof SmtpForm>(name: K, value: SmtpForm[K]) {
    setForm((current) => ({ ...current, [name]: value }))
    setServerErrors((current) => ({ ...current, [name]: undefined }))
  }

  /** Ошибки ответа API: у полей — у полей, остальное — общей строкой */
  function showError(error: unknown) {
    if (error instanceof ApiRequestError && error.issues.length > 0) {
      const fieldErrors = issueFieldErrors(error.issues)
      setServerErrors(fieldErrors)
      const order = [...fieldOrder, 'to', 'currentPassword']
      const first = firstInvalidField(order, fieldErrors)
      if (first) {
        focusField(formRef.current, first)
        return
      }
      // Ошибка не у поля формы (например, итог проверки) — общей строкой
      setFormError(error.issues.map((issue) => issue.message).join('. '))
      return
    }
    if (error instanceof ApiRequestError && error.code === 'check_stale') setChecked(undefined)
    if (error instanceof ApiRequestError && error.code === 'mail_settings_locked') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.mailSmtp })
    }
    setFormError(messageOf(error))
  }

  // Что проверяли, передаём в мутацию явно: пока идёт проверка, поля могут поправить
  const check = useMutation({
    mutationFn: async (checking: { fingerprint: string; to: string }) => {
      const res = await api.mail.smtp.check.$post({
        json: { ...settings, password: form.password, to: checking.to },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: (result, checking) => setChecked({ ...result, ...checking }),
    onError: (error) => {
      setChecked(undefined)
      showError(error)
    },
  })

  /** Форма от новых настроек. sent — с чем ушёл запрос: правки, набранные после, остаются */
  function restart(next: SmtpView['settings'], sent = form) {
    const fresh = formOf(next)
    setBase(next)
    setForm((current) => keepEdits(current, sent, fresh))
    setCurrentPassword('')
    setChecked(undefined)
    setAttempted({})
    setServerErrors({})
  }

  /** Сохранили или удалили: новые настройки в кеш, состояние почты и очередь — заново */
  async function finish(view: SmtpView, sent: SmtpForm, notice: string) {
    // Чтение, начатое до записи, вернуло бы в кеш прежние настройки
    await queryClient.cancelQueries({ queryKey: queryKeys.mailSmtp })
    queryClient.setQueryData(queryKeys.mailSmtp, view)
    restart(view.settings, sent)
    await queryClient.invalidateQueries({
      queryKey: queryKeys.mail,
      predicate: (query) => query.queryKey[1] !== 'smtp',
    })
    onDone(notice)
  }

  // Итог проверки или «без проверки» мутация получает явно (proofFor): тихо превратить одно
  // в другое она не может
  const save = useMutation({
    mutationFn: async ({ proof, sent }: { proof: SaveProof; sent: SmtpForm }) => {
      const res = await api.mail.smtp.$put({
        json: { ...settingsOf(sent), password: sent.password, currentPassword, ...proof },
      })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: async (result, { sent }) => {
      const changed = result.changed.length > 0 ? `Изменено: ${result.changed.join(', ')}.` : ''
      const mailed =
        result.notified > 0
          ? ` Владельцам ушло письмо «Настройки почты изменены» (${result.notified}).`
          : ''
      await finish(result.smtp, sent, `Настройки SMTP сохранены. ${changed}${mailed}`)
    },
    onError: showError,
  })

  const confirm = useConfirm()
  const remove = useMutation({
    mutationFn: async (_: SmtpForm) => {
      const res = await api.mail.smtp.$delete({ json: { currentPassword } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSuccess: (result, sent) =>
      finish(
        result.smtp,
        sent,
        'Настройки SMTP удалены из админки. Почта работает так, как задано на сервере.',
      ),
    onError: showError,
  })

  const busy = check.isPending || save.isPending || remove.isPending

  // Настройки поменяли в другом окне. Нетронутая форма показывает новые, с правками — говорит о них
  const outdated = !busy && smtp.settings?.updatedAt !== base?.updatedAt
  useEffect(() => {
    if (!outdated || unsaved) return
    setBase(smtp.settings)
    setForm(formOf(smtp.settings))
  }, [outdated, unsaved, smtp.settings])

  function startAction(kind: keyof Attempts) {
    onStart()
    setFormError(undefined)
    setServerErrors({})
    setAttempted((current) => ({ ...current, [kind]: true }))
  }

  function runCheck() {
    startAction('check')
    if (!fieldsParsed.success) {
      focusField(formRef.current, firstInvalidField(fieldOrder, zodFieldErrors(fieldsParsed.error)))
      return
    }
    if (!toParsed.success) {
      focusField(formRef.current, 'to')
      return
    }
    check.mutate({ fingerprint, to })
  }

  /** Чем подтверждаем настройки: свежим итогом проверки или явным «без проверки». Нечем — почему */
  function proofFor(mode: 'checked' | 'unchecked'): { proof: SaveProof } | { error: string } {
    if (mode === 'unchecked') return { proof: { skipCheck: true } }
    const checkToken = checkIsFresh ? checked?.checkToken : null
    if (checkToken) return { proof: { checkToken } }
    return {
      error: checked
        ? 'Настройки изменились после проверки: проверьте подключение ещё раз — или сохраните без проверки'
        : 'Сначала проверьте подключение — или нажмите «Сохранить без проверки»',
    }
  }

  async function runSave(mode: 'checked' | 'unchecked') {
    // Без правок сохранять нечего: как у остальных форм, кнопка выключена
    if (!unsaved) return
    startAction('save')
    if (!fieldsParsed.success) {
      focusField(formRef.current, firstInvalidField(fieldOrder, zodFieldErrors(fieldsParsed.error)))
      return
    }
    const proof = proofFor(mode)
    if ('error' in proof) {
      setFormError(proof.error)
      return
    }
    if (!currentParsed.success) {
      focusField(formRef.current, 'currentPassword')
      return
    }
    if (
      mode === 'unchecked' &&
      !(await confirm({
        title: 'Сохранить настройки SMTP без проверки?',
        description: 'Если они неверны, письма (сброс пароля, приглашения) перестанут уходить',
        confirmLabel: 'Сохранить без проверки',
        tone: 'primary',
      }))
    ) {
      return
    }
    save.mutate({ proof: proof.proof, sent: form })
  }

  async function runRemove() {
    startAction('remove')
    if (!currentParsed.success) {
      focusField(formRef.current, 'currentPassword')
      return
    }
    const yes = await confirm({
      title: 'Удалить настройки SMTP из админки?',
      description: 'Почта вернётся к тому, что задано на сервере, — возможно, выключится',
      confirmLabel: 'Удалить настройки',
      cancelLabel: 'Оставить',
    })
    if (!yes) return
    remove.mutate(form)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    runSave('checked')
  }

  const failedStep = checked?.steps.find((step) => !step.ok)

  return (
    <form
      ref={formRef}
      aria-labelledby={headingId}
      className={styles.form}
      onSubmit={submit}
      noValidate
    >
      <h3 id={headingId} className="visually-hidden">
        Изменить настройки SMTP
      </h3>
      <div className={formClassName}>
        <TextInput
          label="Сервер SMTP"
          name="host"
          mono
          value={form.host}
          onChange={(event) => update('host', event.target.value)}
          error={errors.host}
          hint="Например, smtp.yandex.ru"
        />
        <SegmentedControl
          legend="Порт и шифрование"
          name="port"
          options={smtpModes.map((mode) => ({ value: String(mode.port), label: mode.label }))}
          value={String(form.port)}
          onChange={(port) => update('port', Number(port) as SmtpForm['port'])}
        />
        {errors.security && <InlineAlert tone="danger">{errors.security}</InlineAlert>}
        <TextInput
          label="Логин"
          name="user"
          value={form.user}
          onChange={(event) => update('user', event.target.value)}
          error={errors.user}
          hint="Обычно адрес ящика"
        />
        <TextInput
          label="Пароль SMTP"
          name="password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={(event) => update('password', event.target.value)}
          error={errors.password}
          hint={passwordHint(smtp.settings)}
        />
        <TextInput
          label="Адрес отправителя"
          name="fromAddress"
          type="email"
          value={form.fromAddress}
          onChange={(event) => update('fromAddress', event.target.value)}
          error={errors.fromAddress}
          hint="На своём домене с настроенными SPF, DKIM и DMARC"
        />
        <TextInput
          label="Имя отправителя"
          name="fromName"
          value={form.fromName}
          onChange={(event) => update('fromName', event.target.value)}
          error={errors.fromName}
        />
      </div>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>Проверка подключения</legend>
        <p className={mutedClassName}>
          DNS, соединение, TLS, вход и проверочное письмо — по настройкам из формы, ещё не
          сохранённым.
        </p>
        <div className={formClassName}>
          <TextInput
            label="Куда отправить проверочное письмо"
            name="to"
            type="email"
            value={to}
            onChange={(event) => {
              setTo(event.target.value)
              setServerErrors((current) => ({ ...current, to: undefined }))
            }}
            error={errors.to}
            hint={
              smtp.settings?.password === 'set' && !form.password
                ? 'С сохранённым паролем SMTP — только на вашу почту и по сохранённым настройкам'
                : undefined
            }
          />
        </div>
        <FormActions>
          <Button loading={check.isPending} disabled={busy && !check.isPending} onClick={runCheck}>
            {check.isPending ? 'Проверяю…' : 'Проверить подключение'}
          </Button>
        </FormActions>
        {checked && (
          <>
            <ol className={styles.steps} aria-label="Шаги проверки">
              {checked.steps.map((step) => (
                <li key={step.step} className={step.ok ? styles.stepOk : styles.stepFailed}>
                  <Icon name={step.ok ? 'check' : 'close'} className={styles.stepIcon} />
                  <span>
                    <span className="visually-hidden">{step.ok ? 'Пройден:' : 'Не пройден:'}</span>{' '}
                    <strong>{smtpStepTitle(step.step)}</strong>: {step.message}
                  </span>
                </li>
              ))}
            </ol>
            {checked.ok ? (
              <InlineAlert tone={checkIsFresh ? 'success' : 'warning'} live>
                {checkIsFresh
                  ? `Подключение работает: проверочное письмо ушло на ${checked.to}. Можно сохранять`
                  : 'Настройки изменились после проверки — проверьте подключение ещё раз'}
              </InlineAlert>
            ) : (
              <InlineAlert tone="danger">
                Проверка не прошла
                {failedStep ? ` на шаге «${smtpStepTitle(failedStep.step)}»` : ''}: поправьте
                настройки и проверьте ещё раз
              </InlineAlert>
            )}
          </>
        )}
      </fieldset>

      <fieldset className={styles.group}>
        <legend className={styles.legend}>Сохранение</legend>
        <div className={formClassName}>
          <TextInput
            label="Ваш пароль от админки"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(event) => {
              setCurrentPassword(event.target.value)
              setServerErrors((current) => ({ ...current, currentPassword: undefined }))
            }}
            error={errors.currentPassword}
            hint="Почту меняют только с паролем: через неё уходят ссылки сброса пароля, и украденной сессии для этого мало"
          />
        </div>
        {formError && <InlineAlert tone="danger">{formError}</InlineAlert>}
        {outdated && unsaved && (
          <InlineAlert
            tone="warning"
            live
            action={
              <Button size="small" onClick={() => restart(smtp.settings)}>
                Взять новые
              </Button>
            }
          >
            Настройки уже изменили в другом окне. Ваши правки на месте: «Сохранить» запишет их
            поверх
          </InlineAlert>
        )}
        <FormActions>
          <Button
            type="submit"
            variant="primary"
            loading={save.isPending}
            disabled={busy && !save.isPending}
            aria-disabled={!unsaved ? true : undefined}
          >
            Сохранить
          </Button>
          <Button
            onClick={() => runSave('unchecked')}
            disabled={busy}
            aria-disabled={!unsaved ? true : undefined}
          >
            Сохранить без проверки
          </Button>
          {smtp.source === 'database' && (
            <Button
              variant="danger"
              icon="trash"
              loading={remove.isPending}
              disabled={busy && !remove.isPending}
              onClick={runRemove}
            >
              Удалить настройки
            </Button>
          )}
        </FormActions>
      </fieldset>
    </form>
  )
}
