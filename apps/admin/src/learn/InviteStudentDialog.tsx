import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { TextInput } from '../ui/Field'
import { FormActions, formClassName } from '../ui/Screen'
import { issueAt, LearnWriteError } from './authoring-ui'
import { learnWrite } from './learn-api'
import { chosenGrant, emptyAccessChoice, StudentAccessFields } from './StudentAccessFields'
import styles from './Students.module.scss'
import { studentCatalogQuery, studentsApi, useStudentRefresh } from './students-api'

export function InviteStudentDialog({
  siteId,
  onClose,
  onSent,
}: {
  siteId: string
  onClose: () => void
  onSent: () => void
}) {
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [choice, setChoice] = useState(emptyAccessChoice)
  const catalog = useQuery(studentCatalogQuery(siteId))
  const refresh = useStudentRefresh(siteId)
  const grant = chosenGrant(choice)
  const invite = useMutation({
    mutationFn: () =>
      learnWrite(
        studentsApi.invite.$post({
          param: { siteId },
          json: { email, ...(name.trim() && { name: name.trim() }), ...(grant && { grant }) },
        }),
      ),
    onSuccess: async () => {
      onSent()
      await refresh()
    },
  })
  return (
    <Dialog
      open
      onClose={onClose}
      title="Пригласить ученика"
      description="На почту придёт ссылка на кабинет. Для входа ученик запросит код из письма и при первом входе подтвердит согласие."
    >
      <form
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          if (!choice.course || grant) invite.mutate()
        }}
      >
        <TextInput
          label="Почта ученика"
          type="email"
          autoComplete="email"
          required
          maxLength={254}
          value={email}
          error={issueAt(invite.error, 'email')}
          onChange={(event) => setEmail(event.target.value)}
        />
        <TextInput
          label="Имя"
          hint="Необязательно. Ученик сможет поменять его в кабинете."
          value={name}
          maxLength={80}
          error={issueAt(invite.error, 'name')}
          onChange={(event) => setName(event.target.value)}
        />
        <fieldset className={styles.grantForm} disabled={invite.isPending}>
          <legend>Сразу открыть доступ</legend>
          {catalog.isError && <LearnWriteError error={catalog.error} />}
          <StudentAccessFields
            catalog={catalog.data ?? []}
            choice={choice}
            onChange={setChoice}
            optional
          />
        </fieldset>
        <LearnWriteError error={invite.error} />
        <FormActions>
          <Button onClick={onClose}>Отмена</Button>
          <Button
            type="submit"
            variant="primary"
            loading={invite.isPending}
            disabled={Boolean(choice.course && !grant)}
          >
            Отправить приглашение
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}
