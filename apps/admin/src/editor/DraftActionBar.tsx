import type { ReactNode } from 'react'
import { Button } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
import { FormActions } from '../ui/Screen'
import { StatusPill, type StatusTone } from '../ui/StatusPill'
import type { DraftControls } from './use-draft-save'

type DraftActionBarProps = {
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
}

/**
 * Итог действия, кнопки «Сохранить» и «Опубликовать», плашка состояния — одни на все экраны с
 * черновиком. Логика — в useDraftActions; здесь только отрисовка. Обёртку с раскладкой (прилипание
 * к низу колонки) экран держит сам
 */
export function DraftActionBar({
  draft,
  status,
  saveLabel = 'Сохранить',
  publishLabel = 'Опубликовать',
  showPublish = true,
  submitSave = false,
  note,
  children,
}: DraftActionBarProps) {
  const { unsaved, unpublished, pending, saving, publishing, notice } = draft
  return (
    <>
      {notice && (
        <InlineAlert tone={notice.tone} live>
          {notice.text}
        </InlineAlert>
      )}
      {note}
      <FormActions>
        <Button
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
        {showPublish && (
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
        )}
        {status && (
          <StatusPill tone={status.tone} appearance="dot">
            {status.text}
          </StatusPill>
        )}
        {children}
      </FormActions>
    </>
  )
}
