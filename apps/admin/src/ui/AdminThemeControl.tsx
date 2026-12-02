import type { AdminSiteVariables } from '@averra/tokens/admin-theme'
import { type CSSProperties, useId } from 'react'
import {
  type AdminAppearance,
  type AdminColorMode,
  setAdminAppearance,
  setAdminColorMode,
  useAdminTheme,
} from '../theme/admin-theme'
import styles from './AdminThemeControl.module.scss'
import { Icon } from './Icon'
import { SegmentedControl } from './SegmentedControl'

function ThemeThumbnail({
  appearance,
  mode,
}: {
  appearance: AdminAppearance
  mode: AdminColorMode
}) {
  return (
    <span className={styles.thumbnail} data-theme-scope={mode} data-theme-appearance={appearance}>
      <span className={styles.sidebar} />
      <span className={styles.content}>
        <span className={styles.title} />
        <span className={styles.action} />
        <span className={styles.line} />
      </span>
    </span>
  )
}

/** Профиль показывает палитру установки, витрина может передать локальный образец. */
export function AdminThemeControl({
  sitePreview,
}: {
  sitePreview?: AdminSiteVariables | undefined
}) {
  const { mode, appearance } = useAdminTheme()
  const hint = useId()
  return (
    <div
      className={styles.control}
      data-site-palette={sitePreview ? '' : undefined}
      style={sitePreview as CSSProperties | undefined}
    >
      <SegmentedControl
        legend="Оформление"
        appearance="cards"
        columns={2}
        aria-describedby={hint}
        options={[
          {
            value: 'averra',
            label: 'Averra',
            thumbnail: <ThemeThumbnail appearance="averra" mode={mode} />,
          },
          {
            value: 'site',
            label: 'В цветах сайта',
            thumbnail: <ThemeThumbnail appearance="site" mode={mode} />,
          },
        ]}
        value={appearance}
        onChange={setAdminAppearance}
      />
      <SegmentedControl
        legend="Режим"
        wrap
        options={[
          { value: 'light', label: 'Светлый' },
          { value: 'dark', label: 'Тёмный' },
          { value: 'system', label: 'Как в системе' },
        ]}
        value={mode}
        onChange={setAdminColorMode}
      />
      <p id={hint} className={styles.hint}>
        <Icon name="info" />
        <span>
          Админка подстраивает оттенки для контраста. Цвета и скругления обновляются после
          публикации темы сайта.
        </span>
      </p>
    </div>
  )
}
