import {
  type CustomBlockProblem,
  canCompileScripts,
  customBlockScriptFile,
  scriptProblems,
  siteScriptFile,
} from '@averra/blocks/custom-engine'
import {
  customBlockKeysOf,
  MAIN_PAGE_SLUG,
  SiteScript,
  type SiteScriptInput,
  visibleBlocks,
} from '@averra/schema'
import { useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useDeferredValue, useId, useMemo, useRef, useState } from 'react'
import { api } from '../api'
import { useCustomBlockMap } from '../custom-blocks/use-custom-block-map'
import {
  CodeProblems,
  CodeProblemsNote,
  codeMarks,
  focusCodeProblems,
  selectCodeLine,
} from '../editor/CodeProblems'
import { DraftActionBar } from '../editor/DraftActionBar'
import { keepEditedDuringSave } from '../editor/draft-state'
import {
  type Device,
  DeviceSwitch,
  initialDevice,
  Preview,
  PreviewSkeleton,
} from '../editor/Preview'
import { SandboxPreview } from '../editor/SandboxPreview'
import { SiteHistory, useRestoringRevision } from '../editor/SiteHistory'
import {
  draftChangedNotice,
  freshLoadedNotice,
  isDraftChanged,
  useDraftActions,
} from '../editor/use-draft-save'
import { ApiRequestError, apiRequestError, messageOf } from '../errors'
import { zodFieldErrors } from '../forms/field-errors'
import { mediaMapOf } from '../media/media-format'
import { mediaQuery, pageQuery, queryKeys, siteQuery, siteScriptQuery } from '../queries'
import { UnsavedChangesGuard, useReportUnsaved } from '../seo/unsaved'
import { CodeEditor } from '../ui/CodeEditor'
import { FormLock } from '../ui/FormLock'
import { InlineAlert } from '../ui/InlineAlert'
import { LongTextField } from '../ui/LongTextField'
import { Note } from '../ui/Note'
import { PageHeader } from '../ui/PageHeader'
import { Screen } from '../ui/Screen'
import { StatusPill } from '../ui/StatusPill'
import { Switch } from '../ui/Switch'
import { useSiteId, useSitePageTitle } from '../use-site'
import styles from './SiteScriptScreen.module.scss'

type State = {
  draft: SiteScriptInput
  published: SiteScriptInput
  unpublished: boolean
  /** Версия черновика (draft-version.ts): её сверяют сохранение и возврат из истории */
  version: string
  /** Замечания API к сохранённому черновику (см. withProblems в API) */
  problems?: readonly CustomBlockProblem[]
}

/** Форма экрана: код и домены одной строкой на домен */
type Form = { script: string; origins: string }

const formOf = (script: SiteScriptInput): Form => ({
  script: script.script ?? '',
  origins: (script.origins ?? []).join('\n'),
})

const scriptOf = (form: Form) =>
  SiteScript.safeParse({
    script: form.script,
    origins: form.origins
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean),
  })

/**
 * «Скрипт сайта»: свой JS владельца на каждой странице и домены, которые ему нужны (CSP сайта).
 * Черновик и публикация; предпросмотр главной — обычный или со скриптами в изолированной рамке
 */
export function SiteScriptScreen() {
  const siteId = useSiteId()
  const { data: state } = useSuspenseQuery(siteScriptQuery(siteId))
  useSitePageTitle('Скрипт сайта')
  // Редактор — вся рабочая область: на широком экране предпросмотр стоит рядом с кодом
  return (
    <Screen layout="wide">
      <UnsavedChangesGuard>
        <SiteScriptEditor siteId={siteId} state={state} />
      </UnsavedChangesGuard>
    </Screen>
  )
}

function SiteScriptEditor({ siteId, state }: { siteId: string; state: State }) {
  const queryClient = useQueryClient()
  const [saved, setSaved] = useState<Form>(() => formOf(state.draft))
  const [form, setForm] = useState<Form>(saved)
  const [unpublished, setUnpublished] = useState(state.unpublished)
  // Замечания API к сохранённому черновику: разбор кода там, где браузеру его не дают (CSP админки)
  const [checked, setChecked] = useState(state.problems ?? [])
  // Версия черновика, на котором стоят правки формы. Ref: публикация после сохранения в том же
  // действии берёт версию из ответа сохранения
  const version = useRef(state.version)
  const codeRef = useRef<HTMLTextAreaElement>(null)
  const problemsId = useId()

  const parsed = useMemo(() => scriptOf(form), [form])
  const errors = zodFieldErrors(parsed.error)
  const originsError = Object.entries(errors).find(([path]) => path.startsWith('origins'))?.[1]
  const deferred = useDeferredValue(parsed.success ? parsed.data : null)
  const unsaved = form.script !== saved.script || form.origins !== saved.origins
  // Замечания — тем же движком, что проверяет публикация. Без разбора в браузере ошибки разбора
  // берутся из ответа API на сохранённый код: к несохранённому они уже могут не относиться
  const problems = useMemo(() => {
    const local = deferred ? scriptProblems(deferred.script) : []
    if (canCompileScripts() || unsaved) return local
    return [...checked.filter((problem) => problem.level === 'error'), ...local]
  }, [deferred, checked, unsaved])
  const errorCount = problems.filter((problem) => problem.level === 'error').length
  useReportUnsaved(unsaved)

  const scriptApi = api.sites[':siteId'].script
  const param = { siteId }
  // Форма, которую отправили: поля, набранные во время запроса, ответ не перезапишет
  const sent = useRef(form)
  // Ответ сохранения или публикации — keepEdits: набранное за время запроса остаётся. Свежий
  // черновик после конфликта заменяет форму целиком
  const accept = (next: State, keepEdits = false) => {
    const nextForm = formOf(next.draft)
    setSaved(nextForm)
    setForm((current) =>
      keepEdits ? keepEditedDuringSave(sent.current, current, nextForm) : nextForm,
    )
    setUnpublished(next.unpublished)
    setChecked(next.problems ?? [])
    version.current = next.version
    queryClient.setQueryData(queryKeys.siteScript(siteId), next)
  }
  const fetchFresh = () => queryClient.fetchQuery({ ...siteScriptQuery(siteId), staleTime: 0 })
  const actions = useDraftActions({
    unsaved,
    unpublished,
    prepare() {
      sent.current = form
      if (!parsed.success) {
        return { ok: false, notice: { tone: 'danger', text: 'Не сохранить: поправьте домены' } }
      }
      return { ok: true, body: parsed.data }
    },
    async saveRequest(body) {
      const res = await scriptApi.$put({ param, query: { version: version.current }, json: body })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    async fresh() {
      const next = await fetchFresh()
      return {
        body: SiteScript.parse(next.draft),
        adoptVersion: () => {
          version.current = next.version
        },
      }
    },
    savedBody: (saved) => saved.draft,
    async publishRequest(seen) {
      const res = await scriptApi.publish.$post({ param, json: { draft: SiteScript.parse(seen) } })
      if (res.status !== 200) throw await apiRequestError(res)
      return res.json()
    },
    onSaved: (saved) => accept(saved, true),
    async onPublished(published) {
      accept(published, true)
      await queryClient.invalidateQueries({ queryKey: queryKeys.siteRevisions(siteId, 'script') })
    },
    savedNotice: {
      tone: 'success',
      text: 'Черновик сохранён. На сайт он попадёт после публикации',
    },
    publishedNotice: () => ({ tone: 'success', text: 'Опубликовано: сайт пересобирается' }),
    failText: { publish: 'Не опубликовано' },
    async onFailure(error, action) {
      // Скрипт поменяли в другом месте, пока он был открыт: показываем свежий и публиковать даём решить
      if (action === 'publish' && error instanceof ApiRequestError && error.status === 409) {
        const res = await scriptApi.$get({ param })
        if (res.status === 200) accept(await res.json())
        return { conflict: true, notice: { tone: 'warning', text: messageOf(error) } }
      }
      // При сохранении правки в форме — их свежий черновик не заменяет: человек решает сам
      if (isDraftChanged(error)) return draftChangedNotice(error)
      return undefined
    },
  })

  // Черновик с сервера вместо формы: после возврата из истории и по «Загрузить свежую версию»
  const [reloading, setReloading] = useState(false)
  async function reload() {
    setReloading(true)
    try {
      accept(await fetchFresh())
      actions.clear()
      return true
    } catch (error) {
      actions.notify({ tone: 'danger', text: `Не удалось загрузить: ${messageOf(error)}` })
      return false
    } finally {
      setReloading(false)
    }
  }

  // Возврат версии и загрузка свежего черновика заменяют форму целиком: поля на это время закрыты
  const locked = useRestoringRevision(siteId, 'script') || reloading

  const showProblems = () => {
    const line = problems.find((item) => item.level === 'error' && item.line !== undefined)?.line
    if (line !== undefined) selectCodeLine(codeRef.current, line, false)
    focusCodeProblems(problemsId)
  }

  const status = unsaved
    ? { tone: 'warning' as const, text: 'Не сохранено' }
    : unpublished
      ? { tone: 'warning' as const, text: 'Есть неопубликованные правки' }
      : { tone: 'success' as const, text: 'Как на сайте' }

  return (
    <>
      <PageHeader
        title="Скрипт сайта"
        meta={
          <StatusPill tone={status.tone} appearance="dot">
            {status.text}
          </StatusPill>
        }
      />
      <div className={styles.layout}>
        <div className={styles.settings}>
          <Note>
            Свой JS на каждой странице сайта — улучшение поверх рабочего HTML: без него контент,
            ссылки и формы обязаны работать. На сайте скрипт — отдельным файлом, после загрузки
            страницы. Скрипты отдельных блоков — на вкладке «Скрипт» своего блока.
          </Note>
          <FormLock locked={locked}>
            <CodeEditor
              label="Скрипт"
              hint="Тело функции: можно await, нельзя import. Ошибка в скрипте не ломает страницу и другие скрипты"
              language="js"
              value={form.script}
              onChange={(script) => {
                setForm((current) => ({ ...current, script }))
                actions.clear()
              }}
              marks={codeMarks(problems)}
              textareaRef={codeRef}
            />
            <CodeProblems
              id={problemsId}
              problems={problems}
              onJump={(line) => selectCodeLine(codeRef.current, line)}
            />
            <LongTextField
              label="Домены внешних скриптов"
              hint="Один на строку, например https://widget.example.ru. С них скрипту можно грузить код, стили, картинки, фреймы и делать запросы — их разрешит CSP сайта. Метрику и GA4 добавлять не нужно"
              mono
              value={form.origins}
              error={originsError}
              onChange={(origins) => {
                setForm((current) => ({ ...current, origins }))
                actions.clear()
              }}
            />
          </FormLock>
          <div className={styles.actions}>
            <DraftActionBar
              draft={actions}
              loadingFresh={reloading}
              onLoadFresh={async () => {
                if (await reload()) actions.notify(freshLoadedNotice)
              }}
              note={
                errorCount > 0 && (
                  <CodeProblemsNote count={errorCount} listId={problemsId} onShow={showProblems} />
                )
              }
            />
          </div>
          <SiteHistory
            siteId={siteId}
            entity="script"
            canRestore
            unsaved={unsaved}
            busy={actions.pending || reloading}
            version={() => version.current}
            onRestored={async () => {
              await reload()
            }}
            onLoadFresh={reload}
          />
        </div>
        <ScriptPreview siteId={siteId} script={deferred?.script ?? ''} />
      </div>
    </>
  )
}

/**
 * Предпросмотр главной (черновик) с опубликованными своими блоками. «Выполнять скрипты» — та же
 * страница в изолированной рамке со скриптом сайта из формы и скриптами своих блоков страницы
 */
function ScriptPreview({ siteId, script }: { siteId: string; script: string }) {
  const [device, setDevice] = useState<Device>(initialDevice)
  const [run, setRun] = useState(false)
  const { data: site } = useSuspenseQuery(siteQuery(siteId))
  const main = useQuery(pageQuery(siteId, MAIN_PAGE_SLUG))
  const library = useQuery(mediaQuery(siteId))
  const media = useMemo(() => mediaMapOf(library.data?.items ?? []), [library.data])
  const customBlocks = useCustomBlockMap(siteId)
  const pending = main.isPending || library.isPending
  const content = main.data?.draft
  const scripts = useMemo(() => {
    const list = script.trim() === '' ? [] : [{ label: 'сайт', file: siteScriptFile(script) }]
    for (const key of customBlockKeysOf({ blocks: visibleBlocks(content?.blocks ?? []) })) {
      const block = customBlocks[key]
      if (block?.script?.trim()) {
        list.push({ label: key, file: customBlockScriptFile(key, block.script) })
      }
    }
    return list
  }, [script, content, customBlocks])
  return (
    <section aria-label="Предпросмотр главной" className={styles.preview}>
      <div className={styles.previewBar}>
        <Note>Главная страница (черновик)</Note>
        <DeviceSwitch value={device} onChange={setDevice} />
      </div>
      <Switch
        label="Выполнять скрипты"
        hint="Страница в изолированной рамке: скриптам недоступны вход в админку и её данные, формы не отправляются, рамку на чужой адрес браузер не пускает. Скрипт в рамке может передать введённое в ней наружу (WebRTC, CSP это не закрывает): не вводите в предпросмотре пароли и личные данные, черновик от ИИ сначала прочитайте. Шрифты темы там могут замениться системными"
        checked={run}
        disabled={pending || !content}
        onChange={(event) => setRun(event.currentTarget.checked)}
      />
      <div className={styles.frame}>
        {pending ? (
          <PreviewSkeleton device={device} />
        ) : !content ? (
          <InlineAlert tone="warning" title="Не удалось загрузить главную страницу" />
        ) : run ? (
          <SandboxPreview
            title="Главная со скриптами"
            content={content}
            theme={site.theme}
            media={media}
            device={device}
            customBlocks={customBlocks}
            scripts={scripts}
          />
        ) : (
          <Preview
            title="Предпросмотр главной"
            content={content}
            theme={site.theme}
            media={media}
            device={device}
            selectedId={null}
            customBlocks={customBlocks}
          />
        )}
      </div>
    </section>
  )
}
