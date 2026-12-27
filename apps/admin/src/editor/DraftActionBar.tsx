import { type ReactNode, useRef } from 'react'
import { Button } from '../ui/Button'
import { focusAfterRemoval } from '../ui/focus-after-removal'
import { InlineAlert } from '../ui/InlineAlert'
import { FormActions } from '../ui/Screen'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import styles from './DraftActionBar.module.scss'
import type { DraftControls } from './use-draft-save'

/**
 * Как стоят кнопки. row — строкой, «Сохранить» первой. stack — столбиком во всю карточку, главная
 * сверху (карточка состояния записи). bar — две равные кнопки в нижней полосе телефона
 */
type DraftActionLayout = 'row' | 'stack' | 'bar'

type DraftActionBarProps = {
  layout?: DraftActionLayout
  draft: DraftControls
  /**
   * Плашка состояния рядом с кнопками: текст свой у каждого экрана (см. *Status в *-format.ts).
   * Там, где статус уже выведен в шапке страницы, не передают
   */
  status?: { tone: StatusTone; text: string }
  saveLabel?: string
  publishLabel?: string
  showPublish?: boolean
  /**
   * Сохранение — кнопка отправки формы: Enter в полях тоже сохраняет. Без формы — по нажатию
   */
  submitSave?: boolean
  /** Строка между итогом и кнопками, например «Ошибок: 2 — сохранить можно» */
  note?: ReactNode
  /** Кнопки экрана сверх «Сохранить» и «Опубликовать», например «Убрать с сайта» */
  children?: ReactNode
  /**
   * Черновик изменили в другом месте (фаза conflict): кнопка «Загрузить свежую версию» в итоге, как
   * в редакторе страниц. Правки экрана при этом пропадают — об этом говорит текст итога
   */
  onLoadFresh?: () => unknown
  /** Свежая версия загружается: кнопка показывает загрузку */
  loadingFresh?: boolean
}

/**
 * Итог действия, кнопки «Сохранить» и «Опубликовать», плашка состояния — одни на все экраны с
 * черновиком. Логика — в useDraftActions; здесь только отрисовка. Обёртку с раскладкой (прилипание
 * к низу колонки) экран держит сам
 */
export function DraftActionBar({
  layout = 'row',
  draft,
  status,
  saveLabel = 'Сохранить',
  publishLabel = 'Опубликовать',
  showPublish = true,
  submitSave = false,
  note,
  children,
  onLoadFresh,
  loadingFresh = false,
}: DraftActionBarProps) {
  const { unsaved, unpublished, pending, saving, publishing, notice } = draft
  const freshButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const fresh =
    draft.phase === 'conflict' && onLoadFresh ? (
      <Button
        ref={freshButton}
        size="small"
        loading={loadingFresh}
        onClick={async () => {
          await onLoadFresh()
          // Загрузилось — конфликта нет, и кнопка ушла: фокус на «Сохранить», рядом с итогом.
          // Не загрузилось — кнопка на месте, фокус остаётся на ней
          focusAfterRemoval([freshButton.current, saveButton.current])
        }}
      >
        Загрузить свежую версию
      </Button>
    ) : undefined
  const publishButton = showPublish && (
    <Button
      variant="primary"
      loading={publishing}
      aria-disabled={pending || (!unsaved && !unpublished) ? true : undefined}
      onClick={() => {
        if (!pending && (unsaved || unpublished)) void draft.publish()
      }}
    >
      {publishLabel}
    </Button>
  )
  return (
    <>
      {notice && (
        <InlineAlert tone={notice.tone} live action={fresh}>
          {notice.text}
        </InlineAlert>
      )}
      {note}
      <Actions layout={layout}>
        {/* Порядок в разметке — как на экране: Tab идёт сверху вниз */}
        {layout === 'stack' && publishButton}
        <Button
          ref={saveButton}
          type={submitSave ? 'submit' : 'button'}
          loading={saving}
          aria-disabled={!unsaved || pending ? true : undefined}
          onClick={
            submitSave
              ? undefined
              : () => {
                  if (unsaved && !pending) void draft.save()
                }
          }
        >
          {saveLabel}
        </Button>
        {layout !== 'stack' && publishButton}
        {status && (
          <StatusPill tone={status.tone} appearance="dot">
            {status.text}
          </StatusPill>
        )}
        {children}
      </Actions>
    </>
  )
}

function Actions({ layout, children }: { layout: DraftActionLayout; children: ReactNode }) {
  if (layout === 'row') return <FormActions>{children}</FormActions>
  return <div className={styles[layout]}>{children}</div>
}
