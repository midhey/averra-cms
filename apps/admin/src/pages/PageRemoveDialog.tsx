import { planPageRemoval } from '@averra/schema'
import { useRef } from 'react'
import { pagePath } from '../pages-format'
import { recordsCount } from '../records/record-format'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { InlineAlert } from '../ui/InlineAlert'
import { monoClassName, mutedClassName } from '../ui/Screen'
import { AddressMoves } from './AddressMoves'
import { type AddressMove, nestedFate } from './page-moves'

type RemovalMove = AddressMove & { title: string }

type PageRemoveDialogProps = {
  page: { slug: string; title: string }
  pages: readonly { slug: string; title: string }[]
  /** Тип записей, чей это раздел: пока в нём есть записи, удалить страницу нельзя */
  recordType?: { title: string; records: number } | undefined
  /** Что скажет API: какие адреса сменятся вместе с записями или почему нельзя. Нет — ещё не ответил */
  checked?: { moves: readonly RemovalMove[] } | { problem: string } | undefined
  warning?: string | undefined
  pending?: boolean
  onClose: () => void
  onRemove: () => void
}

/**
 * Вопрос перед удалением страницы. У раздела говорит, что станет с вложенными: они остаются и
 * поднимаются на уровень выше. Фокус — на «Оставить», как у подтверждений (useConfirm)
 */
export function PageRemoveDialog({
  page,
  pages,
  recordType,
  checked,
  warning,
  pending = false,
  onClose,
  onRemove,
}: PageRemoveDialogProps) {
  const keepRef = useRef<HTMLButtonElement>(null)
  const plan = planPageRemoval(pages, page.slug)
  // Новый адрес вложенной занят: API откажет, поэтому причина — сразу, а не после нажатия
  const problem =
    recordType && recordType.records > 0
      ? `Это раздел типа «${recordType.title}», в нём ${recordsCount(recordType.records)}. Сначала выберите типу другую страницу раздела: «Типы записей» → «${recordType.title}».`
      : checked
        ? 'problem' in checked
          ? checked.problem
          : undefined
        : plan.ok || plan.reason === 'missing'
          ? undefined
          : plan.message
  const planned = plan.ok ? plan.moves : []
  const moves = checked && 'moves' in checked ? checked.moves : planned
  const [only] = moves
  // Два одинаковых заголовка различает только адрес, а удалить не ту страницу — потерять её
  const twin = pages.some((other) => other.slug !== page.slug && other.title === page.title)

  return (
    <Dialog
      open
      onClose={onClose}
      escapeCloses={!pending}
      title={`Удалить страницу «${page.title}»${twin ? ` (${pagePath(page.slug)})` : ''}?`}
      size="form"
      role="alertdialog"
      initialFocus={keepRef}
      description={
        problem ? (
          <InlineAlert tone="danger" static>
            {problem}
          </InlineAlert>
        ) : (
          <>
            {warning && (
              <InlineAlert tone="warning" live>
                {warning}
              </InlineAlert>
            )}
            {only && (
              <p>
                {nestedFate(page.slug, moves, pages)}
                {moves.length === 1 && (
                  <>
                    <span className={monoClassName}>{pagePath(only.to)}</span>.
                  </>
                )}
              </p>
            )}
            {moves.length > 1 && <AddressMoves moves={moves} label="Новые адреса страниц" />}
            <p className={mutedClassName}>Вернуть «{page.title}» не получится.</p>
          </>
        )
      }
      footer={
        <>
          {/* Пока API не ответил, о записях раздела окно не знает: удалять по неполному вопросу нельзя */}
          {!problem && (
            <Button
              loading={pending}
              onClick={checked && onRemove}
              aria-disabled={!checked || undefined}
            >
              Удалить страницу
            </Button>
          )}
          <Button aria-disabled={pending || undefined} ref={keepRef} onClick={onClose}>
            Оставить
          </Button>
        </>
      }
    />
  )
}
