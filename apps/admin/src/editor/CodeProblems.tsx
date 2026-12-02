import type { CustomBlockProblem } from '@averra/blocks/custom-engine'
import { Button } from '../ui/Button'
import type { LineMark } from '../ui/CodeEditor'
import { lineRange } from '../ui/code-highlight'
import { Icon } from '../ui/Icon'
import { StatusPill } from '../ui/StatusPill'
import styles from './CodeProblems.module.scss'

export function codeMarks(problems: readonly CustomBlockProblem[]) {
  const marks = new Map<number, LineMark>()
  for (const { line, level } of problems) {
    if (line !== undefined && marks.get(line) !== 'error') marks.set(line, level)
  }
  return marks
}

export function selectCodeLine(
  area: HTMLTextAreaElement | null | undefined,
  line: number,
  focus = true,
) {
  if (!area) return
  const { start, end } = lineRange(area.value, line)
  if (focus) {
    area.focus({ preventScroll: true })
    area.scrollIntoView({ block: 'center' })
  }
  area.setSelectionRange(start, end)
  // Выделение без фокуса не прокручивает textarea, а строка может лежать за пределами поля.
  const height = Number.parseFloat(getComputedStyle(area).lineHeight)
  if (Number.isFinite(height))
    area.scrollTop = Math.max(0, (line - 0.5) * height - area.clientHeight / 2)
  area.scrollLeft = 0
}

export function focusCodeProblems(id: string) {
  const list = document.getElementById(id)
  list?.focus({ preventScroll: true })
  list?.scrollIntoView({ block: 'center' })
}

export function CodeProblemsNote({
  count,
  listId,
  onShow,
}: {
  count: number
  listId: string
  onShow: () => void
}) {
  return (
    <div className={styles.note}>
      <span>Ошибок: {count} — сохранить можно, опубликовать нельзя.</span>
      <Button variant="ghost" size="small" aria-controls={listId} onClick={onShow}>
        Показать
      </Button>
    </div>
  )
}

export function CodeProblems({
  id,
  problems,
  onJump,
}: {
  id: string
  problems: readonly CustomBlockProblem[]
  onJump?: (line: number) => void
}) {
  if (problems.length === 0) {
    return (
      <p className={styles.ok} role="status">
        <Icon name="check" size={16} /> Замечаний нет
      </p>
    )
  }
  return (
    <ul id={id} tabIndex={-1} className={styles.problems} aria-label="Замечания">
      {problems.map(({ level, line, message }, index) => (
        <li key={index} className={styles.problem}>
          <StatusPill tone={level === 'error' ? 'danger' : 'warning'}>
            {level === 'error' ? 'Ошибка' : 'Совет'}
          </StatusPill>
          {line !== undefined && onJump && (
            <Button variant="ghost" size="small" onClick={() => onJump(line)}>
              Строка {line}
            </Button>
          )}
          <span>{message}</span>
        </li>
      ))}
    </ul>
  )
}
