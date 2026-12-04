import {
  type LearnAchievementIcon,
  type LearnAchievementIcons,
  type LearnAchievementId,
  LearnCabinetHome,
  type LearnCabinetSettingsUpdate,
  learnAchievements,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { siteQuery } from '../queries'
import { AchievementIconPicker } from '../ui/AchievementIconPicker'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, mutedClassName, Screen, Section } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './AchievementsScreen.module.scss'
import { LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { CabinetHomeFields } from './CabinetHomeFields'
import { coursesQuery, learnSettingsQuery, saveLearnSettings } from './learn-api'

export function AchievementsScreen() {
  usePageTitle('Настройки кабинета')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnSettingsQuery(siteId)
  const { data: saved } = useSuspenseQuery(query)
  const { data: site } = useQuery(siteQuery(siteId))
  const { data: courses } = useQuery(coursesQuery(siteId))
  const featuredCourse = courses?.find(({ published }) => published)?.published ?? undefined
  const [draft, setDraft] = useState<LearnAchievementIcons>()
  const [homeDraft, setHomeDraft] = useState<LearnCabinetHome>()
  const prefix = useId()
  const icons = draft ?? saved.achievementIcons
  const home = homeDraft ?? saved.home ?? {}
  const parsedHome = LearnCabinetHome.safeParse(home)
  const iconsChanged = learnAchievements.some(({ id }) => icons[id] !== saved.achievementIcons[id])
  const homeChanged =
    !parsedHome.success || stableJson(parsedHome.data) !== stableJson(saved.home ?? {})
  const changed = iconsChanged || homeChanged
  useLearnUnsaved(changed)
  const save = useMutation({
    mutationFn: (input: LearnCabinetSettingsUpdate) => saveLearnSettings(siteId, input),
    onSuccess: async (settings) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      queryClient.setQueryData(query.queryKey, settings)
      setDraft(undefined)
      setHomeDraft(undefined)
    },
  })

  function changeIcon(id: LearnAchievementId, icon?: LearnAchievementIcon) {
    const next = { ...icons }
    if (icon) next[id] = icon
    else delete next[id]
    setDraft(next)
    save.reset()
  }

  return (
    <Screen>
      <PageHeader title="Настройки кабинета" />
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && parsedHome.success && !save.isPending) {
            save.mutate({
              ...(iconsChanged && { achievementIcons: icons }),
              ...(homeChanged && { home: parsedHome.data }),
            })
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
            error={save.error}
            onChange={(value) => {
              setHomeDraft(value)
              save.reset()
            }}
          />
        </Section>
        <Section title="Достижения" description="Значки на странице «Прогресс» в кабинете ученика.">
          <ul className={styles.list}>
            {learnAchievements.map(({ id, title, description, icon }) => {
              const descriptionId = `${prefix}-${id}`
              return (
                <Card key={id} as="li">
                  <div className={styles.item}>
                    <div className={styles.heading}>
                      <div>
                        <h3 className={styles.title}>{title}</h3>
                        <p id={descriptionId} className={mutedClassName}>
                          {description}
                        </p>
                      </div>
                      <Button
                        variant="ghost"
                        size="small"
                        aria-label={`По умолчанию: ${title}`}
                        disabled={icons[id] === undefined || save.isPending}
                        onClick={() => changeIcon(id)}
                      >
                        По умолчанию
                      </Button>
                    </div>
                    <AchievementIconPicker
                      legend={title}
                      hideLegend
                      aria-describedby={descriptionId}
                      value={icons[id] ?? icon}
                      disabled={save.isPending}
                      onChange={(value) => changeIcon(id, value === icon ? undefined : value)}
                    />
                  </div>
                </Card>
              )
            })}
          </ul>
        </Section>
        <Card className={styles.actions} padding="compact">
          <FormActions>
            <Button
              variant="primary"
              type="submit"
              disabled={!changed || !parsedHome.success}
              loading={save.isPending}
            >
              Сохранить
            </Button>
            <span role="status">{save.isSuccess && 'Настройки сохранены'}</span>
          </FormActions>
          <LearnWriteError error={save.error} />
        </Card>
      </form>
    </Screen>
  )
}
