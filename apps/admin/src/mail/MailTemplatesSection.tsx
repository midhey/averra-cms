import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { messageOf } from '../errors'
import { changeMailTemplate, type EditableMailTemplate, mailTemplatesQuery } from '../queries'
import { Button } from '../ui/Button'
import { cardClassName } from '../ui/Card'
import { Disclosure } from '../ui/Disclosure'
import { InlineAlert } from '../ui/InlineAlert'
import { QueryState } from '../ui/QueryState'
import { Section } from '../ui/Screen'
import { MailTemplateEditor } from './MailTemplateEditor'

export function MailTemplatesSection({ siteId }: { siteId?: string }) {
  const query = useQuery(mailTemplatesQuery(siteId))
  return (
    <Section
      title={siteId ? 'Письма' : 'Шаблоны писем'}
      description="Тема, строка в списке писем и текст с подстановками. Предпросмотр — на примерных данных."
    >
      <QueryState
        query={query}
        loading="Загружаем шаблоны писем"
        errorTitle="Не удалось загрузить шаблоны писем"
      >
        {(templates) =>
          templates.map((template) => (
            <TemplateCard key={template.id} template={template} siteId={siteId} />
          ))
        }
      </QueryState>
    </Section>
  )
}

function TemplateCard({
  template,
  siteId,
}: {
  template: EditableMailTemplate
  siteId: string | undefined
}) {
  const headingId = useId()
  const client = useQueryClient()
  const [fresh, setFresh] = useState<EditableMailTemplate>()
  const [error, setError] = useState<string>()
  async function load() {
    if (fresh) return
    try {
      const rows = await client.fetchQuery(mailTemplatesQuery(siteId))
      setFresh(rows.find((row) => row.id === template.id))
      setError(undefined)
    } catch (error) {
      setError(messageOf(error))
    }
  }
  return (
    <article className={cardClassName()} aria-labelledby={headingId}>
      <h3 id={headingId}>{template.title}</h3>
      <p>{template.description}</p>
      <Disclosure
        summary={`Редактировать письмо «${template.title}»`}
        onToggle={(event) => {
          if (event.currentTarget.open) void load()
        }}
      >
        {error ? (
          <InlineAlert
            tone="danger"
            title="Не удалось загрузить текст письма"
            action={<Button onClick={() => void load()}>Повторить</Button>}
          >
            {error}
          </InlineAlert>
        ) : fresh ? (
          <MailTemplateEditor
            template={fresh}
            onAction={async (action, text, version) => {
              const result = await changeMailTemplate(siteId, template.id, action, text, version)
              if (action !== 'preview') {
                await client.invalidateQueries({ queryKey: mailTemplatesQuery(siteId).queryKey })
                await client.invalidateQueries({ queryKey: ['mail', 'templates'] })
              }
              return result
            }}
            onReload={async () => {
              const rows = await client.fetchQuery({ ...mailTemplatesQuery(siteId), staleTime: 0 })
              return rows.find((row) => row.id === template.id)
            }}
          />
        ) : (
          <p role="status">Загружаю текст…</p>
        )}
      </Disclosure>
    </article>
  )
}
