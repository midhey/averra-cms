import { CUSTOM_BLOCK_LIMITS, type RecordFieldInput, RecordFields } from '@averra/schema'
import { type FormEvent, useId, useRef, useState } from 'react'
import { countFields, FieldSettings, type RecordFieldOptions } from '../custom-blocks/FieldsBuilder'
import { zodFieldErrors } from '../forms/field-errors'
import { replaceAt } from '../forms/list'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { InlineAlert } from '../ui/InlineAlert'
import { newRecordField, suggestFieldName } from './record-fields'

type FieldDialogProps = {
  /** Поля типа, как они сейчас в форме */
  fields: readonly RecordFieldInput[]
  /** Место поля; равно длине списка — поле новое */
  index: number
  options: RecordFieldOptions
  onDone: (field: RecordFieldInput) => void
  onClose: () => void
}

/**
 * Настройки поля типа записей в окне. Проверяется весь список: одинаковые ключи, два фото в карточке
 * и две выделенные строки видны только вместе
 */
export function FieldDialog({ fields, index, options, onDone, onClose }: FieldDialogProps) {
  const formId = useId()
  const formRef = useRef<HTMLFormElement>(null)
  const existing = fields[index]
  const [field, setField] = useState<RecordFieldInput>(() => existing ?? newRecordField())
  // Ключ нового поля идёт за подписью, пока его не поправили
  const [ownName, setOwnName] = useState(existing !== undefined)
  const [attempted, setAttempted] = useState(false)
  const others = fields.filter((_, at) => at !== index)
  const next = replaceAt(fields, index, field)
  const parsed = RecordFields.safeParse(next)
  const errors = attempted ? zodFieldErrors(parsed.error) : {}
  // Ошибка не у этого поля: например, «выделенное поле одно» стоит у второго из двух
  const elsewhere = Object.entries(errors).find(([path]) => !path.startsWith(`${index}.`))?.[1]

  function change(changed: RecordFieldInput) {
    if (changed.name !== field.name) setOwnName(true)
    else if (!ownName && changed.label !== field.label) {
      return setField({
        ...changed,
        name:
          changed.label.trim() === ''
            ? ''
            : suggestFieldName(
                changed.label,
                others.map(({ name }) => name),
              ),
      })
    }
    setField(changed)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    setAttempted(true)
    if (parsed.success) return onDone(field)
    // Поле с ошибкой помечено после перерисовки: фокус на него — следующим кадром
    requestAnimationFrame(() =>
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
    )
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={existing ? `Поле «${existing.label}»` : 'Новое поле'}
      size="form"
      footer={
        <>
          <Button type="submit" form={formId} variant="primary">
            {existing ? 'Готово' : 'Добавить'}
          </Button>
          <Button onClick={onClose}>Отмена</Button>
        </>
      }
    >
      <form id={formId} ref={formRef} onSubmit={submit} noValidate>
        <FieldSettings
          field={field}
          path={String(index)}
          depth={1}
          total={countFields(next)}
          errors={errors}
          record={options}
          onChange={(changed) => change(changed as RecordFieldInput)}
        />
      </form>
      {elsewhere && <InlineAlert tone="danger">{elsewhere}</InlineAlert>}
    </Dialog>
  )
}

/** Больше полей в тип не помещается: предел общий, с вложенными */
export const fieldsFull = (fields: readonly RecordFieldInput[]) =>
  fields.length >= CUSTOM_BLOCK_LIMITS.fieldsPerLevel ||
  countFields(fields) >= CUSTOM_BLOCK_LIMITS.fields
