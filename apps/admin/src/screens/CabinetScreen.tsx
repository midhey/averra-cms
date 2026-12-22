import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { RelativeTime } from '../pages/PagesTable'
import { cabinetQuery, siteSettingsQuery } from '../queries'
import { SettingsCardActions } from '../seo/SettingsCard'
import { UnsavedChangesGuard } from '../seo/unsaved'
import { useSettingsForm } from '../seo/use-settings-form'
import { buttonClassName } from '../ui/Button'
import { DataTable } from '../ui/DataTable'
import { ExternalLink } from '../ui/ExternalLink'
import { InlineAlert } from '../ui/InlineAlert'
import { PageHeader } from '../ui/PageHeader'
import { formClassName, Screen, Section } from '../ui/Screen'
import { Switch } from '../ui/Switch'
import { usePageTitle } from '../ui/use-page-title'
import { useSiteId } from '../use-site'

/** Личный кабинет посетителей сайта: включить, готов ли вход и кто зарегистрирован */
export function CabinetScreen() {
  // Охранник стоит выше формы: её хук сообщает о правках через его контекст
  return (
    <UnsavedChangesGuard>
      <CabinetBody />
    </UnsavedChangesGuard>
  )
}

function CabinetBody() {
  const siteId = useSiteId()
  const { data: view } = useSuspenseQuery(siteSettingsQuery(siteId))
  const { data: cabinet } = useSuspenseQuery(cabinetQuery(siteId))
  usePageTitle('Личный кабинет', view.settings.name)
  const saved = view.settings.cabinet
  const [values, setValues] = useState(saved)
  const form = useSettingsForm({
    siteId,
    patch: { cabinet: values },
    done: values.enabled
      ? 'Сохранено. Сайт пересобирается: кабинет появится вместе с новой версией'
      : 'Сохранено. Кабинет закрыт, аккаунты людей на месте',
    onSaved: (settings) => setValues(settings.cabinet),
  })
  const set = (patch: Partial<typeof values>) => {
    setValues((current) => ({ ...current, ...patch }))
    form.clear('cabinet.enabled')
  }
  const ready = cabinet.mailReady && cabinet.policyReady

  return (
    <Screen layout="column">
      <PageHeader
        eyebrow={view.settings.name}
        title="Личный кабинет"
        meta="Посетители входят по коду из письма и видят свои заявки"
        actions={
          saved.enabled &&
          cabinet.url && (
            <ExternalLink href={cabinet.url} button={{}}>
              Открыть кабинет
            </ExternalLink>
          )
        }
      />
      <form
        ref={form.formRef}
        aria-label="Личный кабинет"
        className={formClassName}
        onSubmit={form.submit}
        noValidate
      >
        <Section title="Включение" card>
          <Switch
            label="Кабинет на сайте"
            name="cabinet.enabled"
            hint="Выключен — страницы входа нет и пункт в шапке скрыт. Аккаунты людей не удаляются"
            checked={values.enabled}
            onChange={(event) => set({ enabled: event.target.checked })}
            error={form.error('cabinet.enabled')}
          />
          <Switch
            label="Пункт «Кабинет» в шапке"
            name="cabinet.headerLink"
            hint="Без него кабинет открывается только по адресу /account"
            checked={values.headerLink}
            onChange={(event) => set({ headerLink: event.target.checked })}
          />
          {form.notice?.kind === 'error' && (
            <InlineAlert tone="danger">{form.notice.text}</InlineAlert>
          )}
          <SettingsCardActions
            saveLabel="Сохранить"
            pending={form.pending}
            unsaved={form.unsaved}
          />
          {form.notice?.kind === 'done' && (
            <InlineAlert tone="success" live>
              {form.notice.text}
            </InlineAlert>
          )}
        </Section>
      </form>
      <Section title="Что нужно для входа" card>
        {ready && (
          <InlineAlert tone="success">
            Всё готово: почта отправляет письма, политика обработки данных опубликована
          </InlineAlert>
        )}
        {!cabinet.mailReady && (
          <InlineAlert tone="warning" title="Почта не отправляет письма">
            Код для входа приходит письмом. Почту настраивает владелец админки на странице «Почта»
          </InlineAlert>
        )}
        {!cabinet.policyReady && (
          <InlineAlert
            tone="warning"
            title="Нет опубликованной политики обработки данных"
            action={
              <Link to="/seo/cookies" className={buttonClassName({ size: 'small' })}>
                Cookie и согласие
              </Link>
            }
          >
            При регистрации человек соглашается с ней. Без политики вход закрыт
          </InlineAlert>
        )}
      </Section>
      <Section title="Люди" card>
        <p>
          С аккаунтом: {cabinet.total}, новых за неделю: {cabinet.fresh}
        </p>
        {cabinet.people.length > 0 && (
          <DataTable
            caption={
              cabinet.total > cabinet.people.length
                ? `Последние ${cabinet.people.length} зарегистрированных`
                : 'Зарегистрированные люди'
            }
            showCaption={cabinet.total > cabinet.people.length}
            rows={cabinet.people}
            rowKey={({ id }) => id}
            columns={[
              { key: 'name', header: 'Имя', cell: ({ name }) => name },
              { key: 'email', header: 'Почта', cell: ({ email }) => email },
              { key: 'requests', header: 'Заявок из кабинета', cell: ({ requests }) => requests },
              {
                key: 'joined',
                header: 'Регистрация',
                cell: ({ joinedAt }) => (joinedAt ? <RelativeTime iso={joinedAt} /> : null),
              },
            ]}
          />
        )}
      </Section>
    </Screen>
  )
}
