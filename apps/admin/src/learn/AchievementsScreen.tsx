import {
  type LearnAchievementIcon,
  type LearnAchievementIcons,
  type LearnAchievementId,
  learnAchievements,
} from '@averra/schema'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { AchievementIconPicker } from '../ui/AchievementIconPicker'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { PageHeader } from '../ui/PageHeader'
import { FormActions, mutedClassName, Screen } from '../ui/Screen'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'
import styles from './AchievementsScreen.module.scss'
import { LearnWriteError, useLearnUnsaved } from './authoring-ui'
import { learnSettingsQuery, saveLearnSettings } from './learn-api'

export function AchievementsScreen() {
  usePageTitle('Достижения')
  const siteId = useSiteId()
  const queryClient = useQueryClient()
  const query = learnSettingsQuery(siteId)
  const { data: saved } = useSuspenseQuery(query)
  const [draft, setDraft] = useState<LearnAchievementIcons>()
  const prefix = useId()
  const icons = draft ?? saved.achievementIcons
  const changed = learnAchievements.some(({ id }) => icons[id] !== saved.achievementIcons[id])
  useLearnUnsaved(changed)
  const save = useMutation({
    mutationFn: (achievementIcons: LearnAchievementIcons) =>
      saveLearnSettings(siteId, { achievementIcons }),
    onSuccess: async (settings) => {
      await queryClient.cancelQueries({ queryKey: query.queryKey })
      queryClient.setQueryData(query.queryKey, settings)
      setDraft(undefined)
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
      <PageHeader title="Достижения" meta="Значки на странице «Прогресс» в кабинете ученика." />
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          if (changed && !save.isPending) save.mutate(icons)
        }}
      >
        <ul className={styles.list}>
          {learnAchievements.map(({ id, title, description, icon }) => {
            const descriptionId = `${prefix}-${id}`
            return (
              <Card key={id} as="li">
                <div className={styles.item}>
                  <div className={styles.heading}>
                    <div>
                      <h2 className={styles.title}>{title}</h2>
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
        <Card className={styles.actions} padding="compact">
          <FormActions>
            <Button variant="primary" type="submit" disabled={!changed} loading={save.isPending}>
              Сохранить
            </Button>
            <span role="status">{save.isSuccess && 'Значки сохранены'}</span>
          </FormActions>
          <LearnWriteError error={save.error} />
        </Card>
      </form>
    </Screen>
  )
}
