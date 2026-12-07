import {
  LearnAchievementSettings,
  LearnCabinetHome,
  type LearnCabinetSettings,
  type LearnCabinetSettingsUpdate,
} from '@averra/schema'
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { queryKeys, siteQuery } from '../queries'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, mutedClassName, Screen, Section } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import { AchievementSettingsFields } from './AchievementSettingsFields'
import styles from './AchievementsScreen.module.scss'
import { LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { CabinetHomeFields } from './CabinetHomeFields'
import { coursesQuery, learnSettingsQuery, saveLearnSettings } from './learn-api'

const emptyAchievements: LearnAchievementSettings = { builtIn: {}, custom: [] }

export function AchievementsScreen() {
  usePageTitle('Настройки кабинета')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnSettingsQuery(siteId)
  const { data: saved } = useSuspenseQuery(query)
  const { data: site } = useQuery(siteQuery(siteId))
  const { data: courses } = useQuery(coursesQuery(siteId))
  const featuredCourse = courses?.find(({ published }) => published)?.published ?? undefined
  const [draft, setDraft] =
    useState<Pick<LearnCabinetSettings, 'achievementIcons' | 'achievements'>>()
  const [homeDraft, setHomeDraft] = useState<LearnCabinetHome>()
  const icons = draft?.achievementIcons ?? saved.achievementIcons
  const savedAchievements = saved.achievements ?? emptyAchievements
  const achievements = draft?.achievements ?? savedAchievements
  const home = homeDraft ?? saved.home ?? {}
  const parsedHome = LearnCabinetHome.safeParse(home)
  const parsedAchievements = LearnAchievementSettings.safeParse(achievements)
  const iconsChanged = stableJson(icons) !== stableJson(saved.achievementIcons)
  const achievementsChanged =
    !parsedAchievements.success ||
    stableJson(parsedAchievements.data) !== stableJson(savedAchievements)
  const homeChanged =
    !parsedHome.success || stableJson(parsedHome.data) !== stableJson(saved.home ?? {})
  const valid = parsedHome.success && parsedAchievements.success
  const changed = iconsChanged || achievementsChanged || homeChanged
  useLearnUnsaved(changed)
  const save = useMutation({
    mutationFn: (input: LearnCabinetSettingsUpdate) => saveLearnSettings(siteId, input),
    onSuccess: async (settings, update) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      queryClient.setQueryData(query.queryKey, settings)
      setDraft(undefined)
      setHomeDraft(undefined)
      if (update.achievements)
        await queryClient.invalidateQueries({ queryKey: queryKeys.media(siteId) })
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
            save.mutate({
              ...(iconsChanged && { achievementIcons: icons }),
              ...(achievementsChanged && { achievements: parsedAchievements.data }),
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
            save.reset()
          }}
        />
        <Card className={styles.actions} padding="compact">
          <FormActions>
            <Button
              variant="primary"
              type="submit"
              disabled={!changed || !valid}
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
          <LearnWriteError error={save.error} />
        </Card>
      </form>
    </Screen>
  )
}
