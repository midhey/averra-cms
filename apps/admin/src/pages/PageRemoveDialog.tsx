import { planPageRemoval } from '@averra/schema'
import { useRef } from 'react'
import { pagePath } from '../pages-format'
import { recordsCount } from '../records/record-format'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { InlineAlert } from '../ui/InlineAlert'
import { monoClassName, mutedClassName } from '../ui/Screen'
import { AddressMoves } from './AddressMoves'
import { nestedFate } from './page-moves'

type PageRemoveDialogProps = {
  page: { slug: string; title: string }
  pages: readonly { slug: string; title: string }[]
  /** Тип записей, чей это раздел: пока в нём есть записи, удалить страницу нельзя */
  recordType?: { title: string; records: number } | undefined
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
  onClose,
  onRemove,
}: PageRemoveDialogProps) {
  const keepRef = useRef<HTMLButtonElement>(null)
  const plan = planPageRemoval(pages, page.slug)
  // Новый адрес вложенной занят: API откажет, поэтому причина — сразу, а не после нажатия
  const problem =
    recordType && recordType.records > 0
      ? `Это раздел типа «${recordType.title}», в нём ${recordsCount(recordType.records)}. Сначала выберите типу другую страницу раздела: «Типы записей» → «${recordType.title}».`
      : plan.ok || plan.reason === 'missing'
        ? undefined
        : plan.message
  const moves = plan.ok ? plan.moves : []
  const [only] = moves
  // Два одинаковых заголовка различает только адрес, а удалить не ту страницу — потерять её
  const twin = pages.some((other) => other.slug !== page.slug && other.title === page.title)

  return (
    <Dialog
      open
      onClose={onClose}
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
          {!problem && <Button onClick={onRemove}>Удалить страницу</Button>}
          <Button ref={keepRef} onClick={onClose}>
            Оставить
          </Button>
        </>
      }
    />
  )
}
