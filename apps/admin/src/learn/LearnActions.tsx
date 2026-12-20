import { useEffect, useId, useRef, useState } from 'react'
import { Button, IconButton } from '../ui/Button'
import type { IconName } from '../ui/Icon'
import styles from './Authoring.module.scss'

export type LearnAction = {
  label: string
  icon?: IconName
  disabled?: boolean
  danger?: boolean
  run: () => void
}

export function LearnActions({
  label,
  actions,
}: {
  label: string
  actions: readonly LearnAction[]
}) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const area = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !area.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [open])
  if (actions.length === 0) return null
  return (
    <fieldset
      ref={area}
      className={styles.more}
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          setOpen(false)
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <legend className="visually-hidden">{label}</legend>
      <IconButton
        ref={trigger}
        icon="more"
        label={label}
        size="small"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)}
      />
      {open && (
        <div id={id} className={styles.moreActions}>
          {actions.map((action) => (
            <Button
              key={action.label}
              size="small"
              wrap
              align="start"
              icon={action.icon}
              variant={action.danger ? 'danger' : 'quiet'}
              disabled={action.disabled}
              onClick={() => {
                setOpen(false)
                trigger.current?.focus()
                action.run()
              }}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </fieldset>
  )
}
