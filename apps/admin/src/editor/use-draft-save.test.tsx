// @vitest-environment happy-dom
import { DRAFT_CHANGED_CODE, draftVersion } from '@averra/schema'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, NetworkError } from '../errors'
import {
  type DraftOptions,
  type DraftPrepared,
  draftChangedNotice,
  draftPhase,
  isDraftChanged,
  useDraftActions,
  useLostSaveRetry,
} from './use-draft-save'

afterEach(cleanup)

type Body = { title: string }
type Saved = { draft: Body }

const okPrepare = (body: Body) => (): DraftPrepared<Body> => ({ ok: true, body })

function options(
  overrides: Partial<DraftOptions<Body, Saved, Saved>> = {},
): DraftOptions<Body, Saved, Saved> {
  return {
    unsaved: true,
    unpublished: true,
    prepare: okPrepare({ title: 'Черновик' }),
    saveRequest: vi.fn(async (body: Body) => ({ draft: body })),
    savedBody: (saved) => saved.draft,
    publishRequest: vi.fn(async (seen: Body) => ({ draft: seen })),
    onSaved: vi.fn(),
    onPublished: vi.fn(),
    savedNotice: { tone: 'success', text: 'Сохранено' },
    publishedNotice: () => ({ tone: 'success', text: 'Опубликовано' }),
    ...overrides,
  }
}

function setup(initial: DraftOptions<Body, Saved, Saved>) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  return renderHook((props: DraftOptions<Body, Saved, Saved>) => useDraftActions(props), {
    initialProps: initial,
    wrapper,
  })
}

describe('draftPhase', () => {
  const base = { unsaved: false, unpublished: false, saving: false, publishing: false }

  it('без правок и без неопубликованного — idle, с неопубликованным — saved', () => {
    expect(draftPhase(base)).toBe('idle')
    expect(draftPhase({ ...base, unpublished: true })).toBe('saved')
  })

  it('правки — dirty; идущее действие важнее правок', () => {
    expect(draftPhase({ ...base, unsaved: true })).toBe('dirty')
    expect(draftPhase({ ...base, unsaved: true, saving: true })).toBe('saving')
    expect(draftPhase({ ...base, unsaved: true, publishing: true })).toBe('publishing')
  })

  it('неудача важнее правок, конфликт — отдельно от ошибки', () => {
    expect(draftPhase({ ...base, unsaved: true, failure: 'error' })).toBe('error')
    expect(draftPhase({ ...base, unsaved: true, failure: 'conflict' })).toBe('conflict')
    expect(draftPhase({ ...base, failure: 'conflict' })).toBe('conflict')
  })
})

describe('useDraftActions', () => {
  it('без savedNotice сохранение итога не выводит: о черновике говорит плашка экрана', async () => {
    const { result } = setup(options({ savedNotice: undefined }))
    let ok = false
    await act(async () => {
      ok = await result.current.save()
    })
    expect(ok).toBe(true)
    expect(result.current.notice).toBeUndefined()
  })

  it('сохранение без правок ничего не отправляет', async () => {
    const opts = options({ unsaved: false })
    const { result } = setup(opts)
    let ok = true
    await act(async () => {
      ok = await result.current.save()
    })
    expect(ok).toBe(false)
    expect(opts.saveRequest).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('saved')
  })

  it('правки сохранены: итог «Сохранено», фаза — saved (не опубликовано)', async () => {
    const opts = options()
    const { result, rerender } = setup(opts)
    expect(result.current.phase).toBe('dirty')
    await act(async () => {
      await result.current.save()
    })
    expect(opts.saveRequest).toHaveBeenCalledWith({ title: 'Черновик' })
    expect(opts.onSaved).toHaveBeenCalledWith({ draft: { title: 'Черновик' } })
    expect(result.current.notice).toEqual({ tone: 'success', text: 'Сохранено' })
    // Экран после ответа принимает сохранённое: правок больше нет
    rerender({ ...opts, unsaved: false })
    expect(result.current.phase).toBe('saved')
  })

  it('отказ проверки: запроса нет, фокус на поле, фаза — error', async () => {
    const focus = vi.fn()
    const opts = options({
      prepare: () => ({
        ok: false,
        notice: { tone: 'danger', text: 'Поправьте поля' },
        focus,
      }),
    })
    const { result } = setup(opts)
    await act(async () => {
      await result.current.save()
    })
    expect(opts.saveRequest).not.toHaveBeenCalled()
    expect(focus).toHaveBeenCalledOnce()
    expect(result.current.notice).toEqual({ tone: 'danger', text: 'Поправьте поля' })
    expect(result.current.phase).toBe('error')
  })

  it('ошибка API: текст «Не удалось сохранить: сообщение», фаза — error', async () => {
    const opts = options({
      saveRequest: vi.fn(async () => {
        throw new Error('Сервер недоступен')
      }),
    })
    const { result } = setup(opts)
    await act(async () => {
      await result.current.save()
    })
    expect(result.current.notice).toEqual({
      tone: 'danger',
      text: 'Не удалось сохранить: Сервер недоступен',
    })
    expect(result.current.phase).toBe('error')
  })

  it('clear после ошибки: фаза снова dirty, итога нет', async () => {
    const opts = options({
      saveRequest: vi.fn(async () => {
        throw new Error('boom')
      }),
    })
    const { result } = setup(opts)
    await act(async () => {
      await result.current.save()
    })
    expect(result.current.phase).toBe('error')
    act(() => result.current.clear())
    expect(result.current.phase).toBe('dirty')
    expect(result.current.notice).toBeUndefined()
  })

  it('публикация с правками: сначала сохраняет, публикует то, что записал API', async () => {
    const opts = options({
      // API нормализовал черновик: публикуется его версия, а не форма
      saveRequest: vi.fn(async () => ({ draft: { title: 'Как в API' } })),
    })
    const { result } = setup(opts)
    let ok = false
    await act(async () => {
      ok = await result.current.publish()
    })
    expect(ok).toBe(true)
    expect(opts.saveRequest).toHaveBeenCalledOnce()
    expect(opts.publishRequest).toHaveBeenCalledWith({ title: 'Как в API' })
    expect(result.current.notice).toEqual({ tone: 'success', text: 'Опубликовано' })
  })

  it('между сохранением и публикацией второе сохранение не проходит', async () => {
    let refreshed = () => {}
    const opts = options({
      onSaved: () =>
        new Promise<void>((resolve) => {
          refreshed = resolve
        }),
    })
    const { result, rerender } = setup(opts)
    let published: Promise<boolean> | undefined
    await act(async () => {
      published = result.current.publish()
    })
    // Черновик записан, экран ещё обновляет списки, а человек правит дальше
    expect(result.current.pending).toBe(true)
    rerender({ ...opts, prepare: okPrepare({ title: 'Следующая правка' }) })
    let second = true
    await act(async () => {
      second = await result.current.save()
    })
    expect(second).toBe(false)
    await act(async () => {
      refreshed()
      await published
    })
    expect(opts.saveRequest).toHaveBeenCalledOnce()
    expect(opts.publishRequest).toHaveBeenCalledWith({ title: 'Черновик' })
    expect(result.current.pending).toBe(false)
  })

  it('отказ действия экрана с конфликтом — та же фаза, что после сохранения', () => {
    const { result } = setup(options())
    const failure = draftChangedNotice({ message: 'Запись изменили' })
    act(() => result.current.report(failure))
    expect(result.current.phase).toBe('conflict')
    expect(result.current.notice).toEqual(failure.notice)
  })

  it('публикация после публикации сбрасывает «не опубликовано» на экране: фаза — idle', async () => {
    const opts = options({ unsaved: false, unpublished: true })
    const { result, rerender } = setup(opts)
    expect(result.current.phase).toBe('saved')
    await act(async () => {
      await result.current.publish()
    })
    expect(opts.publishRequest).toHaveBeenCalledOnce()
    // Экран после публикации получил черновик с сервера без неопубликованных правок
    rerender({ ...opts, unpublished: false })
    expect(result.current.phase).toBe('idle')
  })

  it('публиковать нечего — ничего не отправляет', async () => {
    const opts = options({ unsaved: false, unpublished: false })
    const { result } = setup(opts)
    let ok = true
    await act(async () => {
      ok = await result.current.publish()
    })
    expect(ok).toBe(false)
    expect(opts.publishRequest).not.toHaveBeenCalled()
  })

  it('конфликт (черновик поменяли в другом месте): фаза conflict, текст предупреждения', async () => {
    const opts = options({
      unsaved: false,
      publishRequest: vi.fn(async () => {
        throw new ApiRequestError(409, 'Черновик изменили', [], 'conflict')
      }),
      onFailure: vi.fn(async () => ({
        conflict: true,
        notice: { tone: 'warning' as const, text: 'Черновик изменили' },
      })),
    })
    const { result } = setup(opts)
    await act(async () => {
      await result.current.publish()
    })
    expect(opts.onFailure).toHaveBeenCalledWith(expect.any(ApiRequestError), 'publish')
    expect(result.current.phase).toBe('conflict')
    expect(result.current.notice).toEqual({ tone: 'warning', text: 'Черновик изменили' })
  })

  it('сохранение в процессе — фаза saving, а кнопки и повторные вызовы не срабатывают', async () => {
    let finish: (value: Saved) => void = () => {}
    const opts = options({
      saveRequest: vi.fn(
        () =>
          new Promise<Saved>((resolve) => {
            finish = resolve
          }),
      ),
    })
    const { result, rerender } = setup(opts)
    let first: Promise<boolean> = Promise.resolve(false)
    act(() => {
      first = result.current.save()
    })
    await vi.waitFor(() => expect(result.current.phase).toBe('saving'))
    expect(result.current.pending).toBe(true)
    let second = true
    await act(async () => {
      second = await result.current.save()
    })
    expect(second).toBe(false)
    expect(opts.saveRequest).toHaveBeenCalledOnce()
    await act(async () => {
      finish({ draft: { title: 'Черновик' } })
      await first
    })
    // Экран после ответа принимает сохранённое: правок больше нет
    rerender({ ...opts, unsaved: false })
    expect(result.current.phase).toBe('saved')
  })
})

describe('ответ на своё сохранение потерялся', () => {
  const changed = () => new ApiRequestError(409, 'Черновик изменили', [], DRAFT_CHANGED_CODE)

  it('409 после обрыва, свежий равен потерянному — версия принята, повтор молча', async () => {
    let version = 'v1'
    let call = 0
    const saveRequest = vi.fn(async (body: Body) => {
      call += 1
      // Первый запрос дошёл до API (там уже v2), но ответ потерялся
      if (call === 1) throw new NetworkError()
      if (version !== 'v2') throw changed()
      return { draft: body }
    })
    const adoptVersion = vi.fn(() => {
      version = 'v2'
    })
    const fresh = vi.fn(async () => ({ body: { title: 'Черновик' }, adoptVersion }))
    const { result } = setup(options({ saveRequest, fresh }))
    await act(async () => {
      await result.current.save()
    })
    expect(result.current.phase).toBe('error')
    let ok = false
    await act(async () => {
      ok = await result.current.save()
    })
    expect(ok).toBe(true)
    expect(adoptVersion).toHaveBeenCalledOnce()
    expect(saveRequest).toHaveBeenCalledTimes(3)
  })

  it('свежий черновик другой — честный конфликт, версия не принята', async () => {
    const saveRequest = vi
      .fn(async (_body: Body): Promise<Saved> => {
        throw changed()
      })
      .mockRejectedValueOnce(new NetworkError())
    const adoptVersion = vi.fn()
    const fresh = vi.fn(async () => ({ body: { title: 'Правка коллеги' }, adoptVersion }))
    const onFailure = (error: unknown) =>
      isDraftChanged(error) ? draftChangedNotice(error) : undefined
    const { result } = setup(options({ saveRequest, fresh, onFailure }))
    await act(async () => {
      await result.current.save()
    })
    await act(async () => {
      await result.current.save()
    })
    expect(result.current.phase).toBe('conflict')
    expect(adoptVersion).not.toHaveBeenCalled()
  })

  /** Сервер черновика: сверяет версию и записывает. lose — запрос дошёл, ответ нет; drop — не дошёл */
  function draftServer() {
    const server = { title: 'Исходный', next: [] as ('lose' | 'drop' | 'gateway')[] }
    let seen = server.title
    let form = 'Исходный'
    const opts = (): DraftOptions<Body, Saved, Saved> =>
      options({
        prepare: okPrepare({ title: form }),
        saveRequest: async (body) => {
          const fate = server.next.shift()
          if (fate === 'drop') throw new NetworkError()
          if (server.title !== seen) throw changed()
          server.title = body.title
          if (fate === 'lose') throw new NetworkError()
          if (fate === 'gateway') throw new ApiRequestError(504, 'API ответил 504')
          return { draft: body }
        },
        onSaved: ({ draft }) => {
          seen = draft.title
        },
        fresh: async () => {
          const { title } = server
          return {
            body: { title },
            adoptVersion: () => {
              seen = title
            },
          }
        },
        onFailure: (error) => (isDraftChanged(error) ? draftChangedNotice(error) : undefined),
      })
    const { result, rerender } = setup(opts())
    const save = async (title: string) => {
      form = title
      rerender(opts())
      await act(async () => {
        await result.current.save()
      })
      return result.current.phase
    }
    return { server, save }
  }

  it.each(['lose', 'gateway'] as const)(
    'несколько обрывов подряд (%s): дошедшее первым сохранение — не чужая правка',
    async (fate) => {
      const { server, save } = draftServer()
      server.next = [fate, 'drop', 'drop']
      expect(await save('AB')).toBe('error')
      expect(await save('ABC')).toBe('error')
      expect(await save('ABCD')).toBe('error')
      expect(await save('ABCDE')).toBe('dirty')
      expect(server.title).toBe('ABCDE')
    },
  )

  it('ответ потерялся и у повтора — следующее сохранение тоже проходит', async () => {
    const { server, save } = draftServer()
    server.next = ['lose']
    await save('AB')
    // Первая попытка получает 409, повтор с новой версией доходит, но без ответа
    let calls = 0
    const next = server.next
    server.next = Object.assign([], {
      shift: () => (++calls === 2 ? 'lose' : next.shift()),
    })
    expect(await save('ABC')).toBe('error')
    expect(server.title).toBe('ABC')
    expect(await save('ABCD')).toBe('dirty')
    expect(server.title).toBe('ABCD')
  })

  it('после обрывов черновик сменил другой человек — конфликт, его правка цела', async () => {
    const { server, save } = draftServer()
    server.next = ['lose', 'drop']
    await save('AB')
    await save('ABC')
    server.title = 'Правка коллеги'
    expect(await save('ABCD')).toBe('conflict')
    expect(await save('ABCD')).toBe('conflict')
    expect(server.title).toBe('Правка коллеги')
  })

  it('свежий черновик не загрузился — это сбой связи, а не конфликт, и повтор возможен', async () => {
    const body = { title: 'Черновик' }
    let known = false
    const saveRequest = vi
      .fn(async (sent: Body): Promise<Saved> => {
        if (!known) throw changed()
        return { draft: sent }
      })
      .mockRejectedValueOnce(new NetworkError())
    const fresh = vi
      .fn(async () => ({
        body,
        adoptVersion: () => {
          known = true
        },
      }))
      .mockRejectedValueOnce(new NetworkError())
    const { result } = setup(options({ saveRequest, fresh }))
    const save = () => act(async () => void (await result.current.save()))
    await save()
    await save()
    expect(result.current.phase).toBe('error')
    expect(result.current.notice?.text).toContain('API не отвечает')
    await save()
    expect(result.current.notice).toEqual({ tone: 'success', text: 'Сохранено' })
  })

  it('409 без обрыва перед ним — свежий черновик не запрашивается', async () => {
    const saveRequest = vi.fn(async (_body: Body): Promise<Saved> => {
      throw changed()
    })
    const fresh = vi.fn(async () => ({ body: { title: 'Черновик' }, adoptVersion: vi.fn() }))
    const { result } = setup(options({ saveRequest, fresh }))
    await act(async () => {
      await result.current.save()
    })
    expect(fresh).not.toHaveBeenCalled()
  })
})

describe('useLostSaveRetry', () => {
  const changed = () => new ApiRequestError(409, 'Черновик изменили', [], DRAFT_CHANGED_CODE)

  it('после потерянного ответа 409 повторяется один раз с версией отправленного', async () => {
    const { result } = renderHook(() => useLostSaveRetry())
    const sent = { questions: ['первый'] }
    const lost = vi.fn(async () => {
      throw new NetworkError()
    })
    await expect(result.current(sent, lost)).rejects.toBeInstanceOf(NetworkError)
    const versions: (string | undefined)[] = []
    const request = vi.fn(async (version?: string) => {
      versions.push(version)
      if (version === undefined) throw changed()
      return 'сохранено'
    })
    expect(await result.current({ questions: ['второй'] }, request)).toBe('сохранено')
    expect(versions).toEqual([undefined, draftVersion(sent)])
  })

  it('несколько обрывов подряд: подходит версия любого из отправленных', async () => {
    const { result } = renderHook(() => useLostSaveRetry())
    const first = { title: 'AB' }
    for (const sent of [first, { title: 'ABC' }, { title: 'ABCD' }]) {
      await expect(
        result.current(sent, async () => {
          throw new NetworkError()
        }),
      ).rejects.toBeInstanceOf(NetworkError)
    }
    // На сервере — самое первое: остальные два запроса не дошли
    const request = vi.fn(async (version?: string) => {
      if (version !== draftVersion(first)) throw changed()
      return 'сохранено'
    })
    expect(await result.current({ title: 'ABCDE' }, request)).toBe('сохранено')
  })

  it('без потерянного ответа 409 — честный конфликт, повтора нет', async () => {
    const { result } = renderHook(() => useLostSaveRetry())
    const request = vi.fn(async () => {
      throw changed()
    })
    await expect(result.current({ title: 'x' }, request)).rejects.toMatchObject({ status: 409 })
    expect(request).toHaveBeenCalledTimes(1)
  })

  it('повтор с версией потерянного тоже 409 — чужая правка: ошибка, третьего запроса нет', async () => {
    const { result } = renderHook(() => useLostSaveRetry())
    await expect(
      result.current({ title: 'потерян' }, async () => {
        throw new NetworkError()
      }),
    ).rejects.toBeInstanceOf(NetworkError)
    const request = vi.fn(async () => {
      throw changed()
    })
    await expect(result.current({ title: 'x' }, request)).rejects.toMatchObject({ status: 409 })
    expect(request).toHaveBeenCalledTimes(2)
  })
})
