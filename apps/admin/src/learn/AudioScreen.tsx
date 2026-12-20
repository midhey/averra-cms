import {
  LearnAudioSettings,
  LearnAudioVoice,
  learnAudioLimits,
  learnAudioVoices,
} from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { formatDateTime } from '../pages-format'
import { Button } from '../ui/Button'
import { useConfirm } from '../ui/Confirm'
import { Dialog } from '../ui/Dialog'
import { Checkbox, Select, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, formClassName, mutedClassName, Screen, Section } from '../ui/Screen'
import { useSiteId, useSitePageTitle } from '../use-site'
import { AudioCoverage } from './AudioCoverage'
import styles from './AudioScreen.module.scss'
import {
  type AudioComputer,
  type AudioPairing,
  audioComputersQuery,
  audioConnectorPath,
  audioSampleUrl,
  issueAudioPairing,
  learnAudioQuery,
  revokeAudioComputer,
  saveAudioSettings,
} from './audio-api'
import { LearnWriteError, useLearnUnsaved } from './authoring-ui'

export function AudioScreen() {
  useSitePageTitle('Озвучка')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnAudioQuery(siteId)
  const { data } = useSuspenseQuery(query)
  const [draft, setDraft] = useState<Omit<LearnAudioSettings, 'speed'> & { speed: string }>()
  const values = draft ?? { ...data.settings, speed: String(data.settings.speed) }
  const parsed = LearnAudioSettings.safeParse({ ...values, speed: Number(values.speed) })
  const changed =
    data.settings.enabled !== values.enabled ||
    data.settings.voice !== values.voice ||
    String(data.settings.speed) !== values.speed
  useLearnUnsaved(changed)
  const save = useMutation({
    mutationFn: (settings: LearnAudioSettings) => saveAudioSettings(siteId, settings),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: query.queryKey, exact: true })
      setDraft(undefined)
    },
  })

  return (
    <Screen layout="column">
      <PageHeader title="Озвучка" />
      <Section title="Покрытие курсов" card>
        <p className={mutedClassName}>
          {data.settings.enabled ? `Фраз в очереди: ${data.queued}` : 'Озвучка выключена'}
        </p>
        {data.courses.length ? (
          <ul className={styles.list}>
            {data.courses.map(({ slug, ...course }) => (
              <li key={slug}>
                <AudioCoverage {...course} />
              </li>
            ))}
          </ul>
        ) : (
          <p className={mutedClassName}>Опубликованных курсов пока нет.</p>
        )}
        {data.sampleKey && (
          <AudioSample key={data.sampleKey} url={audioSampleUrl(siteId, data.sampleKey)} />
        )}
        {data.samplePrevious && (
          <p className={mutedClassName}>Пример записан с прежними настройками.</p>
        )}
      </Section>
      <Section title="Голос" card>
        <form
          className={formClassName}
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (parsed.success && changed && !save.isPending) save.mutate(parsed.data)
          }}
        >
          <Checkbox
            label="Включить озвучку уроков"
            checked={values.enabled}
            disabled={save.isPending}
            onChange={(event) => setDraft({ ...values, enabled: event.currentTarget.checked })}
          />
          <div className={styles.settings}>
            <Select
              label="Голос Kokoro"
              value={values.voice}
              disabled={save.isPending}
              onChange={(event) =>
                setDraft({ ...values, voice: LearnAudioVoice.parse(event.currentTarget.value) })
              }
            >
              {LearnAudioVoice.options.map((voice) => (
                <option key={voice} value={voice}>
                  {learnAudioVoices[voice]}
                </option>
              ))}
            </Select>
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
              onChange={(event) => setDraft({ ...values, speed: event.currentTarget.value })}
            />
          </div>
          <FormActions>
            {/* aria-disabled: после сохранения правок нет, а нажатая кнопка остаётся в фокусе.
                Повтор останавливает проверка в onSubmit */}
            <Button
              variant="primary"
              type="submit"
              aria-disabled={!changed || !parsed.success ? true : undefined}
              loading={save.isPending}
            >
              Сохранить
            </Button>
            <span role="status">{save.isSuccess && !changed && 'Настройки сохранены'}</span>
          </FormActions>
          <LearnWriteError error={save.error} />
        </form>
      </Section>
      <AudioComputers siteId={siteId} />
    </Screen>
  )
}

function AudioSample({ url }: { url: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [problem, setProblem] = useState(false)
  return (
    <>
      <Button
        onClick={() => {
          const player = audio.current
          if (!player) return
          if (playing) player.pause()
          else {
            setProblem(false)
            void player.play().catch(() => setProblem(true))
          }
        }}
      >
        {playing ? 'Остановить пример' : 'Прослушать пример'}
      </Button>
      {/* biome-ignore lint/a11y/useMediaCaption: короткая звуковая проба для выбора голоса */}
      <audio
        ref={audio}
        src={url}
        preload="none"
        hidden
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      {problem && <InlineAlert tone="danger">Не удалось воспроизвести пример.</InlineAlert>}
    </>
  )
}

function AudioComputers({ siteId }: { siteId: string }) {
  const queryClient = useQueryClient()
  const query = audioComputersQuery(siteId)
  const { data: computers } = useSuspenseQuery(query)
  const confirm = useConfirm()
  const connect = useRef<HTMLButtonElement>(null)
  const pairing = useMutation({ mutationFn: () => issueAudioPairing(siteId) })
  const revoke = useMutation({
    mutationFn: (computer: AudioComputer) => revokeAudioComputer(siteId, computer.id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: query.queryKey })
      connect.current?.focus()
    },
  })

  async function disconnect(computer: AudioComputer) {
    if (
      await confirm({
        title: `Отозвать доступ «${computer.name}»?`,
        description: 'Для повторного подключения потребуется новый код.',
        confirmLabel: 'Отозвать',
      })
    )
      revoke.mutate(computer)
  }

  return (
    <Section title="Компьютеры" card>
      <Button
        ref={connect}
        variant="primary"
        onClick={() => pairing.mutate()}
        loading={pairing.isPending}
      >
        Подключить компьютер
      </Button>
      <LearnWriteError error={pairing.error ?? revoke.error} />
      {computers.length ? (
        <ul className={styles.list}>
          {computers.map((computer) => (
            <li className={styles.computer} key={computer.id}>
              <div>
                <strong>{computer.name}</strong>
                <div className={mutedClassName}>
                  {computer.lastUsedAt
                    ? `Последнее обращение · ${formatDateTime(computer.lastUsedAt)}`
                    : 'Запросов пока не было'}
                </div>
              </div>
              <Button
                variant="danger"
                size="small"
                loading={revoke.isPending && revoke.variables?.id === computer.id}
                aria-disabled={revoke.isPending || undefined}
                aria-label={`Отозвать доступ «${computer.name}»`}
                onClick={() => void disconnect(computer)}
              >
                Отозвать
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={mutedClassName}>Подключённых компьютеров пока нет.</p>
      )}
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
  const [copyMessage, setCopyMessage] = useState('')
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
      {commands.map(({ label, text, copy, copied }) => (
        <div key={label} className={formClassName}>
          <TextInput label={label} value={text} readOnly />
          <FormActions>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text)
                  setCopyMessage(copied)
                } catch {
                  setCopyMessage('Выделите команду в поле и скопируйте её вручную')
                }
              }}
            >
              {copy}
            </Button>
          </FormActions>
        </div>
      ))}
      <div role="status">{copyMessage}</div>
    </div>
  )
}
