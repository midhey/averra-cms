import { LessonPlayer, type LessonPlayerProps } from '@averra/blocks/learn-player'
import type { Theme } from '@averra/schema'
import { defaultTheme } from '@averra/tokens'
import { useEffect, useRef, useState } from 'react'
import { stableJson } from '../editor/draft-state'
import { learnThemeCss } from '../theme/learn-theme'
import { Button } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
import { SegmentedControl } from '../ui/SegmentedControl'
import styles from './Authoring.module.scss'
import editorStyles from './LessonEditor.module.scss'
import { lessonBlockTitle } from './LessonOutline'

export type PreviewRequest = { id: string; focus?: boolean }

type PreviewProps = Pick<LessonPlayerProps, 'lesson' | 'study'> & {
  theme?: Theme | undefined
  editing?: {
    selected?: string | undefined
    problem?: string | undefined
    request?: PreviewRequest | undefined
    onSelect: (id: string, showFields?: boolean) => void
    expanded: boolean
    onTogglePreview: () => void
  }
}

export function LessonPreview({ lesson, study, theme = defaultTheme, editing }: PreviewProps) {
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop')
  const controls = useRef(new Map<string, HTMLButtonElement>())
  const request = editing?.request
  useEffect(() => {
    if (!request) return
    const control = controls.current.get(request.id)
    control?.scrollIntoView?.({ block: 'nearest' })
    if (request.focus) control?.focus({ preventScroll: true })
  }, [request])

  // Тема кабинета действует только внутри урока, включая кнопки и кольца фокуса плеера.
  const css = learnThemeCss(theme, `.${styles.preview}`)
  const wrapBlock: LessonPlayerProps['wrapBlock'] =
    editing &&
    ((block, player, number) => {
      const selected = editing.selected === block.id
      const title = number === undefined ? lessonBlockTitle(block.type) : `Упражнение ${number}`
      const caption = selected ? `${title} · редактируется` : title
      return (
        // biome-ignore lint/a11y/useKeyWithClickEvents: Тот же выбор доступен кнопкой в обёртке, поля плеера остаются интерактивными.
        // biome-ignore lint/a11y/noStaticElementInteractions: Клик по содержимому тоже открывает поля блока.
        <div
          className={editorStyles.previewBlock}
          data-selected={selected}
          onClick={() => editing.onSelect(block.id)}
        >
          <Button
            ref={(element) => {
              if (element) controls.current.set(block.id, element)
              else controls.current.delete(block.id)
            }}
            size="small"
            variant="quiet"
            icon="edit"
            className={editorStyles.previewSelect}
            // Имя содержит видимую подпись целиком: голосовой ввод находит кнопку по ней
            aria-label={`Выбрать в предпросмотре: ${caption}`}
            aria-current={selected ? 'true' : undefined}
            onClick={(event) => {
              event.stopPropagation()
              editing.onSelect(block.id, true)
            }}
          >
            {caption}
          </Button>
          <div key={block.type === 'exercise' ? stableJson(block.props) : block.id}>{player}</div>
        </div>
      )
    })
  return (
    <>
      {editing && (
        <div className={editorStyles.previewToolbar}>
          <h2>Предпросмотр</h2>
          <SegmentedControl
            legend="Ширина предпросмотра"
            hideLegend
            value={width}
            options={[
              { value: 'desktop', label: 'Компьютер' },
              { value: 'phone', label: 'Телефон' },
            ]}
            onChange={setWidth}
          />
          <Button size="small" aria-expanded={editing.expanded} onClick={editing.onTogglePreview}>
            {editing.expanded ? 'Свернуть предпросмотр' : 'Развернуть предпросмотр'}
          </Button>
        </div>
      )}
      <div className={editing ? editorStyles.previewContent : undefined}>
        {editing?.problem && (
          <InlineAlert tone="warning">
            Заполните выбранный блок для предпросмотра. {editing.problem}
          </InlineAlert>
        )}
        <div
          className={`${styles.preview} ${editorStyles.frame}`}
          // Плеер — блоки сайта: им нужна шкала сайта (learnThemeCss объявляет её здесь)
          data-site-scale=""
          data-frame-width={editing ? width : undefined}
        >
          <style>{css}</style>
          <LessonPlayer lesson={lesson} study={study} wrapBlock={wrapBlock} titleLevel={2} />
        </div>
      </div>
    </>
  )
}
