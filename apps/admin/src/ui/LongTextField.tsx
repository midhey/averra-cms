import {
  type ComponentPropsWithoutRef,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Button } from './Button'
import { cx } from './cx'
import { Dialog } from './Dialog'
import { Field } from './Field'
import fieldStyles from './Field.module.scss'
import styles from './LongTextField.module.scss'

type Props = Pick<
  ComponentPropsWithoutRef<'textarea'>,
  'aria-describedby' | 'disabled' | 'name' | 'placeholder' | 'readOnly'
> & {
  label: ReactNode
  hint?: ReactNode
  error?: string | undefined
  maxChars?: number | undefined
  /** «54 из 200» без слова «символов» — как у TextInput */
  shortCounter?: boolean | undefined
  mono?: boolean
  value: string
  onChange: (value: string) => void
  /** Действия разметки только у текста, который разбирает parseTextBody */
  format?: 'text-body' | undefined
  /** На широком рабочем экране поле растёт целиком и отдельное окно не требуется */
  expandable?: boolean
  /** Наименьшая высота в строках. По умолчанию — 3, без окна — 2 */
  rows?: number | undefined
  textareaRef?: RefObject<HTMLTextAreaElement | null>
}

function fitTextArea(area: HTMLTextAreaElement) {
  const scrollTop = area.scrollTop
  // Сначала сбрасываем размер, чтобы поле могло уменьшиться после удаления текста
  area.style.blockSize = '0px'
  area.style.blockSize = `${area.scrollHeight + area.offsetHeight - area.clientHeight}px`
  area.scrollTop = scrollTop
}

const existingMarker = /^\s*(?:##|[-–—•])(?:[ \t]+|$)/u

function formatLines(
  area: HTMLTextAreaElement,
  prefix: '## ' | '- ',
  change: (value: string) => void,
) {
  const { value, selectionStart, selectionEnd } = area
  const hasSelection = selectionStart !== selectionEnd
  const from = value.slice(0, selectionStart).lastIndexOf('\n') + 1
  const lineEnd = value.indexOf('\n', hasSelection ? selectionEnd - 1 : selectionEnd)
  const to = lineEnd === -1 ? value.length : lineEnd
  const lines = value.slice(from, to).split('\n')
  const formatted = lines.map((line) =>
    lines.length > 1 && !line.trim() ? line : prefix + line.replace(existingMarker, ''),
  )
  const replacement = formatted.join('\n')

  area.focus({ preventScroll: true })
  area.setRangeText(replacement, from, to)
  if (hasSelection) {
    area.setSelectionRange(from, from + replacement.length)
  } else {
    const delta = (formatted[0]?.length ?? 0) - (lines[0]?.length ?? 0)
    const caret = Math.max(from + prefix.length, selectionStart + delta)
    area.setSelectionRange(caret, caret)
  }
  change(area.value)
}

/** Многострочное поле и развёрнутое окно показывают одно значение из черновика */
export function LongTextField({
  label,
  hint,
  error,
  value,
  onChange,
  maxChars,
  shortCounter,
  mono,
  format,
  expandable = true,
  rows = expandable ? 3 : 2,
  textareaRef,
  name,
  'aria-describedby': describedBy,
  ...inputProps
}: Props) {
  const [expanded, setExpanded] = useState(false)
  const ownRef = useRef<HTMLTextAreaElement>(null)
  const inline = textareaRef ?? ownRef
  const editor = useRef<HTMLTextAreaElement>(null)
  const selection = useRef<[number, number, 'forward' | 'backward' | 'none']>([0, 0, 'none'])

  useLayoutEffect(() => {
    if (inline.current) fitTextArea(inline.current)
  }, [inline, value])

  useLayoutEffect(() => {
    const area = inline.current
    const field = area?.parentElement
    if (!area || !field || typeof ResizeObserver === 'undefined') return
    // Переносы зависят от ширины, в том числе когда показывается вкладка с полем
    let width = 0
    const observer = new ResizeObserver(([entry]) => {
      if (!entry || entry.contentRect.width === width) return
      width = entry.contentRect.width
      if (width > 0) fitTextArea(area)
    })
    observer.observe(field)
    return () => observer.disconnect()
  }, [inline])

  useLayoutEffect(() => {
    if (expanded) editor.current?.setSelectionRange(...selection.current)
  }, [expanded])

  const readSelection = (area: HTMLTextAreaElement | null) => {
    if (area) selection.current = [area.selectionStart, area.selectionEnd, area.selectionDirection]
  }
  const close = () => {
    readSelection(editor.current)
    inline.current?.setSelectionRange(...selection.current)
    setExpanded(false)
  }

  const field = (ref: RefObject<HTMLTextAreaElement | null>, inDialog = false) => (
    <Field
      label={label}
      hint={hint}
      error={error}
      counter={
        maxChars === undefined
          ? undefined
          : { length: value.length, max: maxChars, short: shortCounter }
      }
      className={inDialog ? styles.expanded : undefined}
      aria-describedby={describedBy}
    >
      {(control) => (
        <>
          <div className={styles.actions}>
            {format === 'text-body' && !inputProps.readOnly && (
              <>
                <Button
                  size="small"
                  variant="quiet"
                  disabled={inputProps.disabled}
                  onClick={() => ref.current && formatLines(ref.current, '## ', onChange)}
                >
                  Заголовок
                </Button>
                <Button
                  size="small"
                  variant="quiet"
                  disabled={inputProps.disabled}
                  onClick={() => ref.current && formatLines(ref.current, '- ', onChange)}
                >
                  Список
                </Button>
              </>
            )}
            {!inDialog && expandable && (
              <Button
                size="small"
                disabled={inputProps.disabled}
                aria-haspopup="dialog"
                onClick={(event) => {
                  readSelection(inline.current)
                  event.currentTarget.focus()
                  setExpanded(true)
                }}
              >
                Развернуть
                {/* «Развернуть Подзаголовок»: в инспекторе несколько таких кнопок, диктор их различает */}
                <span className="visually-hidden"> {label}</span>
              </Button>
            )}
          </div>
          <textarea
            {...inputProps}
            {...control}
            ref={ref}
            name={inDialog ? undefined : name}
            className={cx(
              fieldStyles.input,
              mono && fieldStyles.mono,
              styles.input,
              !expandable && styles.inlineOnly,
            )}
            rows={rows}
            style={{ '--rows': rows } as CSSProperties}
            value={value}
            onChange={(event) => onChange(event.currentTarget.value)}
          />
        </>
      )}
    </Field>
  )

  return (
    <>
      {field(inline)}
      {expanded && (
        <Dialog
          open
          size="workspace"
          title="Редактирование текста"
          onClose={close}
          initialFocus={editor}
          footer={
            <Button variant="primary" onClick={close}>
              Готово
            </Button>
          }
        >
          {field(editor, true)}
        </Dialog>
      )}
    </>
  )
}
