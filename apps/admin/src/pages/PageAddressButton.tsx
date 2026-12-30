import type { PageMove } from '@averra/schema'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { messageOf } from '../errors'
import { pagesQuery } from '../queries'
import { Button } from '../ui/Button'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { PHONE_SCREEN, useMediaQuery } from '../ui/use-media-query'
import { PageAddressDialog } from './PageAddressDialog'

type PageAddressButtonProps = {
  siteId: string
  page: { id: string; slug: string; title: string }
  /** Почему сейчас нельзя («сначала сохраните правки»): кнопка остаётся в фокусе, причина — рядом */
  blocked?: string | undefined
  /** Адрес только что сменили, и экран открылся заново: вернуть фокус на эту кнопку */
  focusOnMount?: boolean
  onMoved: (moves: readonly PageMove[]) => void | Promise<void>
}

/** «Раздел и адрес» в редакторе страницы: список страниц нужен только окну и берётся по нажатию */
export function PageAddressButton({
  siteId,
  page,
  blocked,
  focusOnMount = false,
  onMoved,
}: PageAddressButtonProps) {
  const phone = useMediaQuery(PHONE_SCREEN)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLButtonElement>(null)
  const pages = useQuery({ ...pagesQuery(siteId), enabled: open })

  useEffect(() => {
    if (focusOnMount) ref.current?.focus()
  }, [focusOnMount])

  // Пока грузился список, на странице начали править: окно открыло бы редактор заново
  useEffect(() => {
    if (blocked !== undefined) setOpen(false)
  }, [blocked])

  return (
    <>
      <div>
        <Button
          ref={ref}
          size={phone ? 'medium' : 'small'}
          icon="edit"
          loading={open && pages.isPending}
          aria-disabled={blocked !== undefined || undefined}
          title={blocked}
          onClick={() => {
            // Список не загрузился: окно уже «открыто», и само по себе нажатие ничего бы не дало
            if (pages.isError) void pages.refetch()
            setOpen(true)
          }}
        >
          Раздел и адрес
        </Button>
      </div>
      {blocked && <Note size="small">{blocked}</Note>}
      {open && pages.isError && (
        <InlineAlert tone="danger">
          Не удалось загрузить страницы: {messageOf(pages.error)}
        </InlineAlert>
      )}
      {open && blocked === undefined && pages.data && (
        <PageAddressDialog
          siteId={siteId}
          page={page}
          pages={pages.data}
          onClose={() => setOpen(false)}
          onMoved={onMoved}
        />
      )}
    </>
  )
}
