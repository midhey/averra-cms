import {
  type LearnAudioEngine,
  type LearnAudioSettings,
  LearnAudioSettingsInput,
  learnAudioLimits,
} from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { type ReactNode, useRef } from 'react'
import { SettingsConflict } from '../editor/SettingsConflict'
import { isDraftChanged } from '../editor/use-draft-save'
import { useSettingsDraft } from '../editor/use-settings-draft'
import { formatDateTime } from '../pages-format'
import { Button } from '../ui/Button'
import { Checkbox } from '../ui/Checkbox'
import { useConfirm } from '../ui/Confirm'
import { CopyButton } from '../ui/CopyButton'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { PageHeader } from '../ui/PageHeader'
import { ProgressBar } from '../ui/ProgressBar'
import { FormActions, formClassName, mutedClassName, Screen, Section } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { StatusPill } from '../ui/StatusPill'
import { useSiteId, useSitePageTitle } from '../use-site'
import { AudioCoverage } from './AudioCoverage'
import { AudioFailures } from './AudioFailures'
import styles from './AudioScreen.module.scss'
import {
  type AudioComputer,
  type AudioPairing,
  type AudioStatus,
  audioComputersQuery,
  audioConnectorPath,
  checkAudioServer,
  issueAudioPairing,
  learnAudioQuery,
  revokeAudioComputer,
  saveAudioSettings,
} from './audio-api'
import {
  type AudioServer,
  audioReadiness,
  audioServerView,
  computerName,
  isOnline,
} from './audio-status'
import { LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { VoicePicker } from './VoicePicker'

const places = [
  {
    value: 'server',
    label: 'Сервер',
    description: 'Сразу после публикации урока. Ваш компьютер не нужен.',
  },
  {
    value: 'computer',
    label: 'Компьютер',
    description: 'Сервер не нагружается. Работает, пока компьютер включён.',
  },
  {
    value: 'both',
    label: 'Оба',
    description: 'Самый быстрый вариант. Одну фразу дважды не записывают.',
  },
] satisfies { value: LearnAudioEngine; label: string; description: string }[]

type Draft = Pick<LearnAudioSettings, 'voice'> & { engine: LearnAudioEngine; speed: string }
/** Что записать и настройки, от которых шла правка */
type AudioWrite = { settings: LearnAudioSettingsInput; from: LearnAudioSettingsInput }

const draftOf = ({ engine, settings }: AudioStatus): Draft => ({
  engine,
  voice: settings.voice,
  speed: String(settings.speed),
})

export function AudioScreen() {
  useSitePageTitle('Озвучка')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnAudioQuery(siteId)
  const { data } = useSuspenseQuery(query)
  const { data: computers } = useSuspenseQuery(audioComputersQuery(siteId))
  const { enabled } = data.settings
  const {
    base: saved,
    draft: values,
    edit,
    reset,
  } = useSettingsDraft(draftOf(data), (settings) => settings)
  const parsed = LearnAudioSettingsInput.safeParse({
    ...values,
    enabled,
    speed: Number(values.speed),
  })
  const rerecord = saved.voice !== values.voice || saved.speed !== values.speed
  const changed = rerecord || saved.engine !== values.engine
  useLearnUnsaved(changed)
  const write = ({ settings, from }: AudioWrite) => saveAudioSettings(siteId, settings, from)
  const reload = () => queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true })
  const save = useMutation({
    mutationFn: write,
    onSuccess: async () => {
      await reload()
      reset()
    },
  })
  /** enabled меняют отдельно, в шапке: конфликтом с правкой голоса он быть не должен */
  const submit = (base = saved, on = enabled) => {
    if (parsed.success)
      save.mutate({
        settings: { ...parsed.data, enabled: on },
        from: { ...base, speed: Number(base.speed), enabled: on },
      })
  }
  // Включение — отдельное действие в шапке: правки голоса ниже оно не сохраняет и не сбрасывает
  const toggle = useMutation({
    mutationFn: write,
    onSuccess: reload,
    // Настройки поменяли в другом месте: показываем свежие, нажать ещё раз проще, чем выбирать
    onError: (error) => (isDraftChanged(error) ? reload() : undefined),
  })
  const pending = save.isPending || toggle.isPending
  const serverFits = data.server?.state === 'ready' || data.server?.state === 'down'
  // Курс без фраз для озвучки (фотография) показал бы «0 из 0»
  const courses = data.courses.filter(({ total }) => total > 0)
  const readiness = audioReadiness(data, computers)

  return (
    <Screen layout="wide">
      <PageHeader
        title="Озвучка"
        actions={
          <div className={styles.enable}>
            <Checkbox
              label={<strong>Озвучивать уроки</strong>}
              checked={toggle.isPending ? toggle.variables.settings.enabled : enabled}
              aria-busy={toggle.isPending || undefined}
              onChange={(event) => {
                if (!pending)
                  toggle.mutate({
                    settings: { ...data.settings, enabled: event.currentTarget.checked },
                    from: data.settings,
                  })
              }}
            />
          </div>
        }
      />
      <LearnWriteError
        error={toggle.error}
        note={
          isDraftChanged(toggle.error) ? 'Показаны свежие настройки — нажмите ещё раз.' : undefined
        }
      />
      <Section
        title={readiness.title}
        actions={<span className={mutedClassName}>{readiness.note}</span>}
        panel
      >
        <div className={styles.readiness}>
          <ProgressBar
            tone="action"
            aria-label="Готовность озвучки"
            max={Math.max(1, data.total)}
            value={data.ready}
          />
          <p className={mutedClassName}>
            Опубликуйте урок, и новые или изменённые фразы озвучатся сами. Готовая запись сразу
            звучит в уроке, а пока её нет, фразу читает голос браузера.
          </p>
          <AudioFailures {...data.failed} />
          {courses.length ? (
            <ul className={styles.courses}>
              {courses.map(({ slug, ...course }) => (
                <li key={slug}>
                  <AudioCoverage {...course} />
                </li>
              ))}
            </ul>
          ) : (
            <p className={mutedClassName}>В опубликованных курсах пока нечего озвучивать.</p>
          )}
        </div>
      </Section>
      <div className={styles.columns}>
        <form
          className={styles.settings}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (changed && !pending) submit()
          }}
        >
          <SegmentedControl
            legend="Где готовить голос"
            appearance="radios"
            busy={save.isPending}
            value={values.engine}
            onChange={(engine) => edit({ engine })}
            options={places.map((place) =>
              // Выбранное место остаётся доступным: иначе выбор пропал бы с экрана
              place.value === 'computer' || serverFits || saved.engine === place.value
                ? place
                : {
                    ...place,
                    disabled: true,
                    description:
                      data.server?.state === 'unfit'
                        ? 'Сервер не подходит'
                        : placeWait(data.server),
                  },
            )}
          />
          <VoicePicker
            value={values.voice}
            busy={save.isPending}
            onChange={(voice) => edit({ voice })}
          />
          <div className={styles.speed}>
            <TextInput
              label="Скорость"
              type="number"
              min={learnAudioLimits.speedMin}
              max={learnAudioLimits.speedMax}
              step={learnAudioLimits.speedStep}
              error={parsed.error?.issues.find(({ path }) => path[0] === 'speed')?.message}
              value={values.speed}
              disabled={save.isPending}
              required
              onChange={(event) => edit({ speed: event.currentTarget.value })}
            />
          </div>
          <FormActions>
            {/* aria-disabled: после сохранения правок нет, а нажатая кнопка остаётся в фокусе */}
            <Button
              variant="primary"
              type="submit"
              aria-disabled={!changed || !parsed.success || toggle.isPending || undefined}
              loading={save.isPending}
            >
              Сохранить
            </Button>
            <span role="status" className={mutedClassName}>
              {rerecord && enabled && data.ready > 0
                ? 'Все фразы запишутся заново. До тех пор в уроках звучит прежний голос.'
                : save.isSuccess && !changed && 'Настройки сохранены'}
            </span>
          </FormActions>
          {isDraftChanged(save.error) ? (
            <SettingsConflict
              error={save.error}
              busy={save.isPending}
              load={() => queryClient.fetchQuery({ ...query, staleTime: 0 })}
              onFresh={() => {
                reset()
                save.reset()
              }}
              onOverwrite={(fresh) => submit(draftOf(fresh), fresh.settings.enabled)}
            />
          ) : (
            <LearnWriteError error={save.error} />
          )}
        </form>
        <div className={styles.side}>
          {data.server && (
            <AudioServerPanel siteId={siteId} server={data.server} queued={data.queued} />
          )}
          <AudioComputers
            siteId={siteId}
            computers={computers}
            workers={data.workers}
            optional={serverFits}
          />
        </div>
      </div>
    </Screen>
  )
}

const placeWait = (server: AudioServer | null) =>
  server?.state === 'checking' ? 'Сервер ещё проверяется' : 'Сначала установите озвучку на сервер'

function AudioServerPanel({
  siteId,
  server,
  queued,
}: {
  siteId: string
  server: AudioServer
  queued: number
}) {
  const queryClient = useQueryClient()
  const check = useMutation({
    mutationFn: () => checkAudioServer(siteId),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: learnAudioQuery(siteId).queryKey, exact: true }),
  })
  return (
    <AudioServerCard
      server={server}
      queued={queued}
      action={
        // Пока идёт проверка, нажатая кнопка остаётся на месте: иначе пропал бы фокус
        (server.state === 'checking' ? check.isSuccess : server.state !== 'missing') && (
          <Button
            size="small"
            loading={check.isPending || server.state === 'checking'}
            onClick={() => check.mutate()}
          >
            Проверить ещё раз
          </Button>
        )
      }
      error={<LearnWriteError error={check.error} />}
    />
  )
}

export function AudioServerCard({
  server,
  queued,
  action,
  error,
}: {
  server: AudioServer
  queued: number
  action?: ReactNode
  error?: ReactNode
}) {
  const view = audioServerView(server, queued)
  const command = useRef<HTMLElement>(null)
  return (
    <Section title="Сервер" actions={<StatusPill tone={view.tone}>{view.status}</StatusPill>} panel>
      <p>{view.text}</p>
      <p className={mutedClassName}>{view.hint}</p>
      {view.command && (
        <>
          <code ref={command} className={styles.command}>
            {view.command}
          </code>
          <FormActions>
            <CopyButton
              size="small"
              text={view.command}
              copied="Команда скопирована"
              source={command}
            >
              Скопировать команду
            </CopyButton>
          </FormActions>
        </>
      )}
      {action && <FormActions>{action}</FormActions>}
      {error}
    </Section>
  )
}

function AudioComputers({
  siteId,
  computers,
  workers,
  optional,
}: {
  siteId: string
  computers: AudioComputer[]
  /** Кто записывает прямо сейчас: id компьютеров */
  workers: readonly string[]
  optional: boolean
}) {
  const queryClient = useQueryClient()
  const confirm = useConfirm()
  const connect = useRef<HTMLButtonElement>(null)
  const pairing = useMutation({ mutationFn: () => issueAudioPairing(siteId) })
  const revoke = useMutation({
    mutationFn: (computer: AudioComputer) => revokeAudioComputer(siteId, computer.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: audioComputersQuery(siteId).queryKey })
      connect.current?.focus()
    },
  })

  async function disconnect(computer: AudioComputer) {
    if (
      await confirm({
        title: `Отозвать доступ «${computerName(computer.name)}»?`,
        description: 'Для повторного подключения потребуется новый код.',
        confirmLabel: 'Отозвать',
      })
    )
      revoke.mutate(computer)
  }

  return (
    <Section title="Компьютеры" panel>
      {(optional || computers.length === 0) && (
        <p className={mutedClassName}>
          {optional
            ? 'Необязательно. Компьютер ускорит озвучку больших курсов.'
            : 'Подключите компьютер с Windows, macOS или Linux: он запишет голос вместо сервера.'}
        </p>
      )}
      {computers.length > 0 && (
        <ul className={styles.computers}>
          {computers.map((computer) => (
            <li className={styles.computer} key={computer.id}>
              <span className={styles.computerText}>
                <strong>{computerName(computer.name)}</strong>
                <span className={mutedClassName}>
                  {workers.includes(computer.id)
                    ? 'Записывает фразы'
                    : isOnline(computer)
                      ? 'На связи, ждёт новых фраз'
                      : computer.lastUsedAt
                        ? `Был на связи ${formatDateTime(computer.lastUsedAt)}`
                        : 'Ещё не выходил на связь'}
                </span>
              </span>
              <Button
                variant="danger"
                size="small"
                loading={revoke.isPending && revoke.variables?.id === computer.id}
                aria-disabled={revoke.isPending || undefined}
                aria-label={`Отозвать доступ «${computerName(computer.name)}»`}
                onClick={() => void disconnect(computer)}
              >
                Отозвать
              </Button>
            </li>
          ))}
        </ul>
      )}
      <FormActions>
        <Button ref={connect} onClick={() => pairing.mutate()} loading={pairing.isPending}>
          Подключить компьютер
        </Button>
      </FormActions>
      <LearnWriteError error={pairing.error ?? revoke.error} />
      {pairing.data && <PairingDialog pairing={pairing.data} onClose={() => pairing.reset()} />}
    </Section>
  )
}

function PairingDialog({ pairing, onClose }: { pairing: AudioPairing; onClose: () => void }) {
  return (
    <Dialog
      open
      title="Подключить компьютер"
      description={`Код действует один раз и до ${formatDateTime(pairing.expiresAt)}.`}
      onClose={onClose}
      footer={<Button onClick={onClose}>Закрыть</Button>}
    >
      <div className={formClassName}>
        <TextInput label="Код привязки" value={pairing.code} readOnly />
        <AudioPairingCommands origin={window.location.origin} code={pairing.code} />
      </div>
    </Dialog>
  )
}

export function AudioPairingCommands({ origin, code }: { origin: string; code: string }) {
  const commands = [
    {
      label: 'Шаг 1. Скачать файл',
      text: `irm ${origin}${audioConnectorPath()} -OutFile averra-voice.mjs`,
      copy: 'Скопировать команду скачивания',
      copied: 'Команда скачивания скопирована',
    },
    {
      label: 'Шаг 2. Подключить компьютер',
      text: `node averra-voice.mjs connect ${origin} --code ${code}`,
      copy: 'Скопировать команду подключения',
      copied: 'Команда подключения скопирована',
    },
  ]

  return (
    <div className={formClassName}>
      <p className={mutedClassName}>
        Выполните обе команды в PowerShell на компьютере с Node.js 22 или новее.
      </p>
      {commands.map((command) => (
        <PairingCommand key={command.label} {...command} />
      ))}
    </div>
  )
}

/** Команда в поле и «Скопировать»: при отказе браузера команда выделяется в поле */
function PairingCommand({
  label,
  text,
  copy,
  copied,
}: {
  label: string
  text: string
  copy: string
  copied: string
}) {
  const field = useRef<HTMLInputElement>(null)
  return (
    <div className={formClassName}>
      <TextInput ref={field} label={label} value={text} readOnly />
      <FormActions>
        <CopyButton text={text} copied={copied} source={field}>
          {copy}
        </CopyButton>
      </FormActions>
    </div>
  )
}
