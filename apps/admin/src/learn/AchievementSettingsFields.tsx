import {
  type LearnAchievementIcon,
  type LearnAchievementIcons,
  type LearnAchievementId,
  type LearnAchievementSettings,
  learnAchievementLimits,
  learnAchievementMediaTypes,
  learnAchievements,
} from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { MediaPickField } from '../media/MediaPickField'
import { thumbnailUrl } from '../media/media-format'
import { mediaQuery } from '../queries'
import { AchievementIcon } from '../ui/AchievementIcon'
import { AchievementIconPicker } from '../ui/AchievementIconPicker'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { TextArea, TextInput } from '../ui/Field'
import { mutedClassName, Section } from '../ui/Screen'
import { Switch } from '../ui/Switch'
import { AchievementConditionFields, type AchievementCourse } from './AchievementConditionFields'
import styles from './AchievementsScreen.module.scss'

type Custom = LearnAchievementSettings['custom'][number]
type BuiltIn = NonNullable<LearnAchievementSettings['builtIn'][LearnAchievementId]>

export function AchievementSettingsFields({
  siteId,
  settings,
  icons,
  savedCustom,
  courses,
  pending,
  onChange,
}: {
  siteId: string
  settings: LearnAchievementSettings
  icons: LearnAchievementIcons
  savedCustom: readonly Custom[]
  courses: readonly AchievementCourse[]
  pending: boolean
  onChange: (settings: LearnAchievementSettings, icons: LearnAchievementIcons) => void
}) {
  const [editing, setEditing] = useState<string>()
  const { builtIn, custom } = settings
  const hasMedia = [...Object.values(builtIn), ...custom].some((badge) => badge?.mediaId)
  const { data: media } = useQuery({ ...mediaQuery(siteId), enabled: hasMedia })
  const picture = (mediaId: string | undefined) => {
    const file = mediaId && media?.items.find(({ id }) => id === mediaId)
    return file ? thumbnailUrl(file.variants) : undefined
  }
  const atLimit = custom.length >= learnAchievementLimits.custom

  function add() {
    const id = `custom-${crypto.randomUUID()}`
    const item: Custom = {
      id,
      title: '',
      description: '',
      icon: 'star',
      condition: { type: 'lessons', threshold: 1 },
    }
    onChange({ ...settings, custom: [item, ...custom] }, icons)
    setEditing(id)
  }

  function updateBuiltIn(id: LearnAchievementId, patch: Partial<BuiltIn>, nextIcons = icons) {
    const value = { ...builtIn[id], ...patch }
    const next = { ...builtIn }
    if (value.title !== undefined || value.disabled || value.mediaId) next[id] = value
    else delete next[id]
    onChange({ ...settings, builtIn: next }, nextIcons)
  }

  function updateCustom(id: string, patch: Partial<Omit<Custom, 'id'>>) {
    onChange(
      {
        ...settings,
        custom: custom.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      },
      icons,
    )
  }

  return (
    <Section
      title="Достижения"
      description="Условия, названия и значки на странице «Прогресс»."
      actions={
        <Button
          icon="plus"
          disabled={pending || atLimit}
          title={
            atLimit
              ? `Можно добавить до ${learnAchievementLimits.custom} своих достижений`
              : undefined
          }
          onClick={add}
        >
          Добавить достижение
        </Button>
      }
    >
      <ul className={styles.list}>
        {custom.map((item) => {
          const { id, title, description, disabled, icon, mediaId } = item
          return (
            <AchievementRow
              key={id}
              title={title || 'Новое достижение'}
              description={description}
              icon={icon}
              picture={picture(mediaId)}
              shown={!disabled}
              pending={pending}
              editing={editing === id}
              onToggle={(checked) => updateCustom(id, { disabled: checked ? undefined : true })}
              onEdit={() => setEditing(editing === id ? undefined : id)}
            >
              <div className={styles.fields}>
                <TextInput
                  label="Название"
                  required
                  maxLength={learnAchievementLimits.title}
                  value={title}
                  onChange={(event) => updateCustom(id, { title: event.target.value })}
                />
                <TextArea
                  label="Описание"
                  rows={2}
                  required
                  maxLength={learnAchievementLimits.description}
                  value={description}
                  onChange={(event) => updateCustom(id, { description: event.target.value })}
                />
              </div>
              <AchievementConditionFields
                value={item.condition}
                courses={courses}
                onChange={(condition) => updateCustom(id, { condition })}
              />
              <BadgeFields
                siteId={siteId}
                id={id}
                title={title || 'Новое достижение'}
                icon={icon}
                mediaId={mediaId}
                pending={pending}
                onIcon={(icon) => updateCustom(id, { icon, mediaId: undefined })}
                onMedia={(mediaId) => updateCustom(id, { mediaId })}
              />
              {!savedCustom.some((saved) => saved.id === id) && (
                <Button
                  variant="quiet"
                  size="small"
                  onClick={() => {
                    onChange(
                      { ...settings, custom: custom.filter((badge) => badge.id !== id) },
                      icons,
                    )
                    setEditing(undefined)
                  }}
                >
                  Отменить добавление
                </Button>
              )}
            </AchievementRow>
          )
        })}
        {learnAchievements.map(({ id, title: defaultTitle, description, icon: defaultIcon }) => {
          const value = builtIn[id]
          const title = value?.title ?? defaultTitle
          const icon = icons[id] ?? defaultIcon
          function chooseIcon(chosen: LearnAchievementIcon) {
            const next = { ...icons }
            if (chosen === defaultIcon) delete next[id]
            else next[id] = chosen
            updateBuiltIn(id, { mediaId: undefined }, next)
          }
          return (
            <AchievementRow
              key={id}
              title={title}
              description={description}
              icon={icon}
              picture={picture(value?.mediaId)}
              shown={!value?.disabled}
              pending={pending}
              editing={editing === id}
              onToggle={(checked) => updateBuiltIn(id, { disabled: checked ? undefined : true })}
              onEdit={() => setEditing(editing === id ? undefined : id)}
            >
              <TextInput
                label="Название"
                required
                maxLength={learnAchievementLimits.title}
                value={title}
                onChange={(event) => {
                  const text = event.target.value
                  updateBuiltIn(id, { title: text === defaultTitle ? undefined : text })
                }}
              />
              <BadgeFields
                siteId={siteId}
                id={id}
                title={title}
                icon={icon}
                mediaId={value?.mediaId}
                pending={pending}
                onIcon={chooseIcon}
                onMedia={(mediaId) => updateBuiltIn(id, { mediaId })}
              />
              {(icon !== defaultIcon || value?.mediaId) && (
                <Button
                  variant="quiet"
                  size="small"
                  aria-label={`По умолчанию: ${title}`}
                  onClick={() => chooseIcon(defaultIcon)}
                >
                  По умолчанию
                </Button>
              )}
            </AchievementRow>
          )
        })}
      </ul>
    </Section>
  )
}

function AchievementRow({
  title,
  description,
  icon,
  picture,
  shown,
  pending,
  editing,
  onToggle,
  onEdit,
  children,
}: {
  title: string
  description: string
  icon: LearnAchievementIcon
  picture: string | undefined
  shown: boolean
  pending: boolean
  editing: boolean
  onToggle: (shown: boolean) => void
  onEdit: () => void
  children: ReactNode
}) {
  return (
    <Card as="li" padding="compact">
      <div className={styles.row}>
        <span className={styles.badgePreview}>
          {picture ? <img src={picture} alt="" /> : <AchievementIcon name={icon} />}
        </span>
        <div className={styles.heading}>
          <h3>{title}</h3>
          {description && <p className={mutedClassName}>{description}</p>}
        </div>
        <div className={styles.rowActions}>
          <Switch
            label="Показывать"
            aria-label={`Показывать «${title}»`}
            checked={shown}
            disabled={pending}
            onChange={(event) => onToggle(event.target.checked)}
          />
          <Button
            size="small"
            aria-expanded={editing}
            aria-label={`${editing ? 'Свернуть' : 'Изменить'}: ${title}`}
            onClick={onEdit}
            disabled={pending}
          >
            {editing ? 'Свернуть' : 'Изменить'}
          </Button>
        </div>
      </div>
      {editing && (
        <fieldset className={styles.editor} disabled={pending}>
          {children}
        </fieldset>
      )}
    </Card>
  )
}

function BadgeFields({
  siteId,
  id,
  title,
  icon,
  mediaId,
  pending,
  onIcon,
  onMedia,
}: {
  siteId: string
  id: string
  title: string
  icon: LearnAchievementIcon
  mediaId: string | undefined
  pending: boolean
  onIcon: (icon: LearnAchievementIcon) => void
  onMedia: (mediaId: string | undefined) => void
}) {
  return (
    <div className={styles.iconFields}>
      <AchievementIconPicker
        legend={`Встроенный значок: ${title}`}
        value={mediaId ? undefined : icon}
        disabled={pending}
        onChange={onIcon}
      />
      <MediaPickField
        siteId={siteId}
        label="Картинка из медиатеки"
        name={`achievement-image-${id}`}
        value={mediaId ?? null}
        allowSvg
        mimeTypes={learnAchievementMediaTypes}
        square
        disabled={pending}
        onChange={(selected) => onMedia(selected ?? undefined)}
      />
    </div>
  )
}
