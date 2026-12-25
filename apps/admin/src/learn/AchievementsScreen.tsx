import {
  LearnAchievementSettings,
  LearnCabinetHome,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
  LearnCabinetTutor,
  type LearnProgressImport,
  learnAchievementMediaTypes,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { SettingsConflict } from '../editor/SettingsConflict'
import { isDraftChanged } from '../editor/use-draft-save'
import { ApiRequestError } from '../errors'
import { MediaPickField } from '../media/MediaPickField'
import { queryKeys, siteQuery } from '../queries'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { TextInput } from '../ui/Field'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, mutedClassName, Screen, Section } from '../ui/Screen'
import { useSiteId, useSitePageTitle } from '../use-site'
import { AchievementSettingsFields } from './AchievementSettingsFields'
import styles from './AchievementsScreen.module.scss'
import { issueAt, LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { type CabinetHomeDraft, CabinetHomeFields } from './CabinetHomeFields'
import { coursesQuery, learnSettingsQuery, saveLearnSettings } from './learn-api'
import { ProgressImportFields } from './ProgressImportFields'

const emptyAchievements: LearnAchievementSettings = { builtIn: {}, custom: [] }

export function AchievementsScreen() {
  useSitePageTitle('Настройки кабинета')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnSettingsQuery(siteId)
  const { data: current } = useSuspenseQuery(query)
  // Настройки на момент первой правки: перечитанные в фоне выдали бы чужую правку за увиденную
  const [base, setBase] = useState<LearnCabinetSettings>()
  const saved = base ?? current
  const { data: site } = useQuery(siteQuery(siteId))
  const { data: courses } = useQuery(coursesQuery(siteId))
  const featuredCourse = courses?.find(({ published }) => published)?.published ?? undefined
  const [draft, setDraft] =
    useState<Pick<LearnCabinetSettings, 'achievementIcons' | 'achievements'>>()
  const [homeDraft, setHomeDraft] = useState<CabinetHomeDraft>()
  const [logoDraft, setLogoDraft] = useState<LearnCabinetSettingsUpdate['logo']>()
  const [tutorDraft, setTutorDraft] = useState<LearnCabinetSettings['tutor']>()
  // undefined — не трогали, null — перенос выключен
  const [importDraft, setImportDraft] = useState<LearnProgressImport | null>()
  const icons = draft?.achievementIcons ?? saved.achievementIcons
  const savedAchievements = saved.achievements ?? emptyAchievements
  const achievements = draft?.achievements ?? savedAchievements
  const home = homeDraft ?? saved.home ?? {}
  const logo = logoDraft === undefined ? saved.logo : logoDraft
  const tutor = tutorDraft ?? saved.tutor ?? {}
  const progressImport = importDraft === undefined ? (saved.progressImport ?? null) : importDraft
  const sample = home.sample
  const parsedHome = LearnCabinetHome.safeParse({
    ...home,
    sample: sample?.sentence.trim()
      ? {
          ...sample,
          options: typeof sample.options === 'string' ? sample.options.split(',') : sample.options,
        }
      : undefined,
  })
  const parsedAchievements = LearnAchievementSettings.safeParse(achievements)
  const parsedTutor = LearnCabinetTutor.safeParse(tutor)
  const iconsChanged = stableJson(icons) !== stableJson(saved.achievementIcons)
  const achievementsChanged =
    !parsedAchievements.success ||
    stableJson(parsedAchievements.data) !== stableJson(savedAchievements)
  const homeChanged =
    !parsedHome.success || stableJson(parsedHome.data) !== stableJson(saved.home ?? {})
  const tutorChanged =
    !parsedTutor.success || stableJson(parsedTutor.data) !== stableJson(saved.tutor ?? {})
  const valid = parsedHome.success && parsedAchievements.success && parsedTutor.success
  const logoChanged = stableJson(logo ?? null) !== stableJson(saved.logo ?? null)
  const importChanged = stableJson(progressImport) !== stableJson(saved.progressImport ?? null)
  const changed =
    iconsChanged ||
    achievementsChanged ||
    homeChanged ||
    logoChanged ||
    tutorChanged ||
    importChanged
  useLearnUnsaved(changed)
  /** Правка поля: ошибка прошлого сохранения уже не про неё */
  function edit() {
    setBase((seen) => seen ?? current)
    save.reset()
  }
  function dropEdits() {
    setBase(undefined)
    setDraft(undefined)
    setHomeDraft(undefined)
    setLogoDraft(undefined)
    setTutorDraft(undefined)
    setImportDraft(undefined)
  }
  const save = useMutation({
    mutationFn: ({
      update,
      from,
    }: {
      update: LearnCabinetSettingsUpdate
      from: LearnCabinetSettings
    }) => saveLearnSettings(siteId, update, from),
    onSuccess: async (settings, { update }) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      queryClient.setQueryData(query.queryKey, settings)
      dropEdits()
      if (update.achievements || update.logo !== undefined)
        await queryClient.invalidateQueries({ queryKey: queryKeys.media(siteId) })
    },
  })
  const homeIssues =
    save.error instanceof ApiRequestError
      ? save.error.issues
      : parsedHome.error?.issues.map(({ path, message }) => ({
          path: ['home', ...path].map(String).join('.'),
          message,
        }))
  const homeError = (field: string) => {
    const key = `home.${field}`
    return homeIssues?.find(({ path }) => path === key || path.startsWith(`${key}.`))?.message
  }
  const saveButton = useRef<HTMLButtonElement>(null)
  const tutorError = (field: keyof typeof tutor) =>
    issueAt(save.error, `tutor.${field}`) ??
    parsedTutor.error?.issues.find(({ path }) => path[0] === field)?.message

  /** Отправить изменённые разделы. from — настройки, от которых идут правки */
  const submit = (from = saved) =>
    save.mutate({
      from,
      update: {
        ...(iconsChanged && { achievementIcons: icons }),
        ...(achievementsChanged && { achievements: parsedAchievements.data }),
        ...(homeChanged && { home: parsedHome.data }),
        ...(logoChanged && { logo: logo ?? null }),
        ...(tutorChanged && { tutor: parsedTutor.data }),
        // null снимает настройку: кабинет снова принимает только свою резервную копию
        ...(importChanged && { progressImport }),
      },
    })

  return (
    <Screen layout="column">
      <PageHeader title="Настройки кабинета" />
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && valid && !save.isPending) {
            // Enter из поля: на время записи поля выключаются, и фокус с поля упал бы на body.
            // Переводим его на «Сохранить» — она занята, но остаётся в фокусе и объявит итог
            if (event.currentTarget.contains(document.activeElement)) saveButton.current?.focus()
            submit()
          }
        }}
      >
        <Section
          title="Главная кабинета"
          description="Пустые поля заполняются данными первого опубликованного курса."
          card
        >
          <CabinetHomeFields
            value={home}
            course={featuredCourse}
            siteName={site?.name}
            theme={site?.theme}
            disabled={save.isPending}
            errorAt={homeError}
            onChange={(value) => {
              setHomeDraft(value)
              edit()
            }}
          />
        </Section>
        <Section
          title="Логотип кабинета"
          description="SVG или PNG. Если логотип кабинета не выбран, используется логотип из шапки сайта."
          card
        >
          <div className={styles.fields}>
            <MediaPickField
              siteId={siteId}
              label="Для шапки"
              name="logo.light"
              value={logo?.light ?? null}
              mimeTypes={learnAchievementMediaTypes}
              disabled={save.isPending}
              error={issueAt(save.error, 'logo.light')}
              onChange={(light) => {
                setLogoDraft(light ? { ...logo, light } : null)
                edit()
              }}
            />
            <MediaPickField
              siteId={siteId}
              label="Для тёмного подвала (необязательно)"
              name="logo.dark"
              hint="Сначала выберите логотип для шапки. Без картинки в подвале будет название сайта."
              value={logo?.dark ?? null}
              mimeTypes={learnAchievementMediaTypes}
              disabled={save.isPending || !logo}
              error={issueAt(save.error, 'logo.dark')}
              onChange={(dark) => {
                if (!logo) return
                setLogoDraft({ light: logo.light, ...(dark && { dark }) })
                edit()
              }}
            />
          </div>
        </Section>
        <Section title={LearnCabinetTutor.meta()?.title ?? 'Преподаватель'} card>
          <div className={styles.fields}>
            <TextInput
              label="Имя"
              value={tutor.name ?? ''}
              maxChars={60}
              disabled={save.isPending}
              error={tutorError('name')}
              onChange={(event) => {
                setTutorDraft({ ...tutor, name: event.target.value })
                edit()
              }}
            />
            <TextInput
              label="Подпись"
              value={tutor.note ?? ''}
              maxChars={80}
              disabled={save.isPending}
              error={tutorError('note')}
              onChange={(event) => {
                setTutorDraft({ ...tutor, note: event.target.value })
                edit()
              }}
            />
          </div>
        </Section>
        <Section
          title="Перенос прогресса"
          description="Ученик сможет загрузить в разделе «Прогресс» файл другого приложения, и его баллы, словарь и достижения лягут в выбранные курсы сайта."
          card
        >
          <ProgressImportFields
            value={progressImport}
            courses={courses?.map(({ slug, draft, published }) => ({
              slug,
              title: (published ?? draft).title,
            }))}
            disabled={save.isPending}
            errorAt={(path) => issueAt(save.error, path)}
            onChange={(value) => {
              setImportDraft(value)
              edit()
            }}
          />
        </Section>
        <AchievementSettingsFields
          siteId={siteId}
          settings={achievements}
          icons={icons}
          savedCustom={savedAchievements.custom}
          courses={
            courses?.map(({ slug, draft, published }) => ({ slug, ...(published ?? draft) })) ?? []
          }
          pending={save.isPending}
          onChange={(achievements, achievementIcons) => {
            setDraft({ achievements, achievementIcons })
            edit()
          }}
        />
        <Card className={styles.actions} padding="compact">
          <FormActions>
            {/* aria-disabled, а не disabled: после сохранения правок нет, а нажатая кнопка должна
                остаться в фокусе, чтобы диктор прочитал «Настройки сохранены» рядом с ней */}
            <Button
              ref={saveButton}
              variant="primary"
              type="submit"
              aria-disabled={!changed || !valid ? true : undefined}
              loading={save.isPending}
            >
              Сохранить
            </Button>
            <span role="status">{save.isSuccess && 'Настройки сохранены'}</span>
          </FormActions>
          {!parsedAchievements.success && (
            <p className={mutedClassName}>
              Заполните название, описание и условие в открытых настройках достижения.
            </p>
          )}
          {isDraftChanged(save.error) ? (
            <SettingsConflict
              error={save.error}
              busy={save.isPending}
              load={() => queryClient.fetchQuery({ ...query, staleTime: 0 })}
              onFresh={() => {
                dropEdits()
                save.reset()
              }}
              onOverwrite={(fresh) => {
                setBase(fresh)
                submit(fresh)
              }}
            />
          ) : (
            <LearnWriteError error={save.error} />
          )}
        </Card>
      </form>
    </Screen>
  )
}
