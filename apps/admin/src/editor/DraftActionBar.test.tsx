// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, it } from 'vitest'
import { DraftActionBar } from './DraftActionBar'
import type { DraftControls, DraftNotice } from './use-draft-save'

afterEach(cleanup)

function controls(phase: DraftControls['phase'], notice: DraftNotice): DraftControls {
  return {
    phase,
    notice,
    unsaved: false,
    unpublished: false,
    pending: false,
    saving: false,
    publishing: false,
    save: async () => false,
    publish: async () => false,
    notify: () => {},
    report: () => {},
    clear: () => {},
  }
}

/** Экран с конфликтом: «Загрузить свежую версию» удаётся или нет — по флагу */
function Screen({ succeeds }: { succeeds: boolean }) {
  const [loaded, setLoaded] = useState(false)
  const draft = loaded
    ? controls('idle', { tone: 'success', text: 'Загружена свежая версия черновика' })
    : controls('conflict', { tone: 'danger', text: 'Черновик изменили. Загрузите свежую версию' })
  return (
    <DraftActionBar
      draft={draft}
      onLoadFresh={async () => {
        if (succeeds) setLoaded(true)
      }}
    />
  )
}

it('после «Загрузить свежую версию» кнопка уходит, а фокус — на «Сохранить», не на body', async () => {
  render(<Screen succeeds />)
  const fresh = screen.getByRole('button', { name: 'Загрузить свежую версию' })
  fresh.focus()
  fireEvent.click(fresh)
  await screen.findByText('Загружена свежая версия черновика')
  expect(screen.queryByRole('button', { name: 'Загрузить свежую версию' })).toBeNull()
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Сохранить' })),
  )
})

it('загрузка не удалась: кнопка на месте, фокус остаётся на ней', async () => {
  render(<Screen succeeds={false} />)
  const fresh = screen.getByRole('button', { name: 'Загрузить свежую версию' })
  fresh.focus()
  fireEvent.click(fresh)
  // Несколько кадров, за которые помощник фокуса успел бы его перенести
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(document.activeElement).toBe(fresh)
})
