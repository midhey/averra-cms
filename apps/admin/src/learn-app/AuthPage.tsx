import {
  type LearnCodeConfirmation,
  LearnEmailRequest,
  LearnOtpCode,
  type LearnRegistrationRequired,
  type LearnStudentProfile,
  learnRegistrationConsent,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Button, buttonClassName } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { cx } from '../ui/cx'
import { ExternalLink } from '../ui/ExternalLink'
import { FloatingInput } from '../ui/Field'
import { Icon } from '../ui/Icon'
import { InlineAlert } from '../ui/InlineAlert'
import { Skeleton, SkeletonBar } from '../ui/Skeleton'
import { TextLinkButton } from '../ui/TextLink'
import { accountProblem, LearnRequestError, learnAccount, learnQueries } from './api'
import styles from './learn.module.scss'
import { LearnLink } from './navigation'
import type { LearnRouter } from './router'
import { studentStore, useStudent } from './student-store'
import { usePageTitle } from './View'

type Step =
  // crowded — коды сейчас уходят не всем: предупреждаем, чтобы письма не ждали зря
  | { kind: 'email' | 'code'; email: string; crowded?: boolean }
  | { kind: 'profile'; email: string; registration: LearnRegistrationRequired }
type Issue = { field: string; message: string }

const resendDelay = 60
const [consentStart, consentLink, consentEnd] = learnRegistrationConsent
const timeLabel = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

export function AuthPage({
  intent,
  next,
}: {
  intent: LearnCodeConfirmation['intent']
  next?: string
}) {
  const { data, isPending, isError } = useQuery(learnQueries.theme)
  const { studentId } = useStudent()
  const navigate = useNavigate<LearnRouter>()
  const [step, setStep] = useState<Step>({ kind: 'email', email: '' })
  const [issue, setIssue] = useState<Issue>()
  const [busy, setBusy] = useState(false)
  const deadlines = useRef(new Map<string, number>())
  const [now, setNow] = useState(Date.now)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const lastStep = useRef(step.kind)
  const signingUp = intent === 'register'
  const returnPath =
    next && (import.meta.env.DEV && !next.startsWith('/pay/') ? `/learn.html${next}` : next)
  const title =
    step.kind === 'profile'
      ? 'Новый ученик'
      : step.kind === 'code'
        ? 'Код из письма'
        : signingUp
          ? 'Регистрация'
          : 'Вход в кабинет'
  usePageTitle(title)

  const resendIn = Math.max(0, Math.ceil(((deadlines.current.get(step.email) ?? 0) - now) / 1000))
  useEffect(() => {
    if (step.kind !== 'code' || !resendIn) return
    const timer = window.setTimeout(() => setNow(Date.now()), 1000)
    return () => window.clearTimeout(timer)
  }, [step.kind, resendIn, now])
  useEffect(() => {
    if (lastStep.current === step.kind) return
    lastStep.current = step.kind
    if (step.kind === 'profile') heading.current?.focus()
    else input.current?.focus()
  }, [step.kind])

  const errorAt = (field: string) => (issue?.field === field ? issue.message : undefined)
  const showError = (field: string, message: string) => setIssue({ field, message })
  const changeEmail = () => {
    if (busy) return
    setIssue(undefined)
    setStep({ kind: 'email', email: step.email })
  }
  const postpone = (email: string, seconds: number) => {
    const at = Date.now()
    deadlines.current.set(email, at + seconds * 1000)
    setNow(at)
  }

  async function sendCode(email: string, field: 'email' | 'code') {
    if (busy) return
    const remaining = Math.ceil(((deadlines.current.get(email) ?? 0) - Date.now()) / 1000)
    if (remaining > 0) {
      showError(field, `Повторить отправку можно через ${timeLabel(remaining)}`)
      return
    }
    setBusy(true)
    setIssue(undefined)
    try {
      const { busy: crowded } = await learnAccount.requestCode(email)
      postpone(email, resendDelay)
      if (step.kind === 'code' && input.current) {
        input.current.value = ''
        input.current.focus()
      }
      setStep({ kind: 'code', email, crowded })
    } catch (error) {
      if (error instanceof LearnRequestError && error.retryAfter) postpone(email, error.retryAfter)
      showError(field, accountProblem(error))
      // Ошибку прочтёт role="alert", а фокус — на поле: исправлять ученику там
      input.current?.focus()
    } finally {
      setBusy(false)
    }
  }

  async function signedIn(profile: LearnStudentProfile) {
    studentStore.open(profile.id)
    if (returnPath) window.location.assign(returnPath)
    else await navigate({ to: '/profile', replace: true })
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setIssue(undefined)
    const fields = new FormData(event.currentTarget)
    if (step.kind === 'email') {
      const parsed = LearnEmailRequest.safeParse({ email: fields.get('email') })
      if (!parsed.success)
        return showError('email', parsed.error.issues[0]?.message ?? 'Укажите адрес почты')
      await sendCode(parsed.data.email, 'email')
      return
    }
    setBusy(true)
    try {
      if (step.kind === 'profile') {
        if (!fields.has('consent'))
          return showError('consent', 'Отметьте согласие на обработку персональных данных')
        await signedIn(
          await learnAccount.register({
            email: step.email,
            intent,
            confirmation: step.registration.confirmation,
            name: String(fields.get('name') ?? ''),
            consent: true,
          }),
        )
      } else {
        const code = LearnOtpCode.safeParse(fields.get('code'))
        if (!code.success) return showError('code', 'Введите шесть цифр из письма')
        const result = await learnAccount.verifyCode({ email: step.email, code: code.data, intent })
        if ('status' in result)
          setStep({ kind: 'profile', email: step.email, registration: result })
        else await signedIn(result)
      }
    } catch (error) {
      const field = error instanceof LearnRequestError ? error.field : undefined
      if (step.kind === 'profile' && field === 'confirmation') {
        setStep({ kind: 'code', email: step.email })
        showError('code', accountProblem(error))
      } else if (step.kind === 'code') {
        showError('code', accountProblem(error))
        // Неверный код: фокус на поле, а не там, где была кнопка «Войти»
        input.current?.focus()
      } else
        showError(field === 'name' || field === 'consent' ? field : 'form', accountProblem(error))
    } finally {
      setBusy(false)
    }
  }

  const showForm = !studentId && !isPending && !isError && Boolean(data?.account)
  return (
    <section className={styles.auth} data-learn-reload-deferred={showForm || undefined}>
      <header className={styles.authHeading}>
        {step.kind === 'profile' && !studentId && (
          <ol className={styles.authSteps} aria-label="Шаги регистрации">
            <li>
              <Icon name="check" /> Почта подтверждена
            </li>
            <li aria-current="step">Профиль</li>
          </ol>
        )}
        <h1 tabIndex={-1} ref={heading}>
          {title}
        </h1>
        {showForm && step.kind === 'email' && <p>Пришлём код на почту — пароль не нужен.</p>}
        {showForm && step.kind === 'code' && (
          <>
            <p>Отправили 6 цифр на</p>
            <div className={styles.authAddress}>
              <strong>{step.email}</strong>
              <TextLinkButton
                variant="action"
                onClick={changeEmail}
                aria-disabled={busy || undefined}
              >
                Изменить почту
              </TextLinkButton>
            </div>
          </>
        )}
        {showForm && step.kind === 'profile' && (
          <p>{step.email} — такого ученика ещё нет. Последний шаг, и кабинет готов.</p>
        )}
      </header>
      {studentId ? (
        returnPath ? (
          <a
            className={cx(buttonClassName({ variant: 'primary' }), styles.fitAction)}
            href={returnPath}
          >
            Продолжить
          </a>
        ) : (
          <LearnLink
            className={cx(buttonClassName({ variant: 'primary' }), styles.fitAction)}
            to="/profile"
          >
            Открыть аккаунт
          </LearnLink>
        )
      ) : isPending ? (
        <Skeleton className={styles.stack} label="Загружаем форму входа">
          <SkeletonBar shape="control" />
          <SkeletonBar shape="control" />
        </Skeleton>
      ) : !showForm ? (
        <p>Вход сейчас недоступен.</p>
      ) : (
        <form
          key={step.kind}
          className={styles.stack}
          onSubmit={submit}
          noValidate
          aria-busy={busy}
        >
          {step.kind === 'email' && (
            <FloatingInput
              label="Электронная почта"
              ref={input}
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              required
              readOnly={busy}
              defaultValue={step.email}
              error={errorAt('email')}
              onInput={() => setIssue(undefined)}
            />
          )}
          {step.kind === 'code' && (
            <FloatingInput
              label="Код из письма"
              code
              error={errorAt('code')}
              ref={input}
              name="code"
              autoComplete="one-time-code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              readOnly={busy}
              onInput={() => setIssue(undefined)}
            />
          )}
          {step.kind === 'profile' && (
            <>
              <FloatingInput
                label="Как к вам обращаться"
                name="name"
                autoComplete="given-name"
                maxLength={80}
                defaultValue={step.registration.name}
                readOnly={busy}
                hint="Необязательно"
                error={errorAt('name')}
                onInput={() => setIssue(undefined)}
              />
              <Checkbox
                className={styles.authConsent}
                name="consent"
                required
                disabled={busy}
                error={errorAt('consent')}
                announceError
                onChange={() => setIssue(undefined)}
                label={
                  <>
                    {consentStart}
                    <ExternalLink href={step.registration.policyUrl} variant="inherit" icon={false}>
                      {consentLink}
                    </ExternalLink>
                    {consentEnd}
                  </>
                }
              />
            </>
          )}
          {errorAt('form') && <InlineAlert tone="danger">{errorAt('form')}</InlineAlert>}
          {/* loading, а не disabled: выключенная кнопка во время запроса потеряла бы фокус */}
          <Button type="submit" variant="primary" size="large" block loading={busy}>
            {step.kind === 'email'
              ? 'Получить код'
              : step.kind === 'code'
                ? 'Войти'
                : 'Создать кабинет'}
          </Button>
          {step.kind === 'code' && (
            <div className={styles.authHint}>
              <p>
                {step.crowded
                  ? 'Сейчас слишком много запросов, и письмо может не прийти. Тогда попробуйте позже.'
                  : 'Письма нет? Проверьте «Спам».'}
              </p>
              <TextLinkButton
                variant="action"
                aria-disabled={busy || resendIn > 0 || undefined}
                aria-busy={busy || undefined}
                onClick={() => {
                  if (!busy && resendIn === 0) void sendCode(step.email, 'code')
                }}
                aria-describedby={resendIn > 0 ? 'learn-resend-time' : undefined}
              >
                Отправить код ещё раз
              </TextLinkButton>
              {resendIn > 0 && (
                <p id="learn-resend-time">
                  Можно через <strong>{timeLabel(resendIn)}</strong>
                </p>
              )}
            </div>
          )}
        </form>
      )}
      {showForm && step.kind === 'email' && (
        <p className={styles.authHint}>
          {signingUp ? 'Уже есть аккаунт? ' : 'Впервые здесь? '}
          <LearnLink
            to={signingUp ? '/login' : '/register'}
            search={{ next }}
            className={styles.authHintLink}
          >
            {signingUp ? 'Войти' : 'Зарегистрироваться'}
          </LearnLink>
        </p>
      )}
    </section>
  )
}
