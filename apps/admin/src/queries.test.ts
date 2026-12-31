// @vitest-environment happy-dom
import { QueryCache, QueryClient, QueryObserver } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import { ApiRequestError } from './errors'
import { forgetForbidden, personalData, queryKeys, switchSiteRole } from './queries'

const forbidden = new ApiRequestError(403, 'Нет доступа', [], 'forbidden')

it('закрыли доступ — загруженное раньше из кеша уходит, при сбое сервера остаётся', async () => {
  const client = new QueryClient({ queryCache: new QueryCache({ onError: forgetForbidden }) })
  const answers: (string | Error)[] = [
    'Анна',
    new ApiRequestError(500, 'Сбой', [], 'internal'),
    forbidden,
  ]
  const query = {
    queryKey: queryKeys.leads('site'),
    retry: false,
    queryFn: async () => {
      const answer = answers.shift()
      if (answer instanceof Error) throw answer
      return answer
    },
  }
  await client.fetchQuery(query)
  await client.fetchQuery(query).catch(() => {})
  expect(client.getQueryData(query.queryKey)).toBe('Анна')
  await client.fetchQuery(query).catch(() => {})
  expect(client.getQueryData(query.queryKey)).toBeUndefined()
})

it('сменилась роль, а ответа сервера нет: открытые персональные данные уходят с экрана сразу', async () => {
  const client = new QueryClient()
  let answer = async () => 'Анна'
  const open = new QueryObserver(client, {
    queryKey: queryKeys.lead('site', 'one'),
    meta: personalData,
    queryFn: () => answer(),
  })
  const stop = open.subscribe(() => {})
  await expect.poll(() => open.getCurrentResult().data).toBe('Анна')
  answer = () => new Promise(() => {})
  void switchSiteRole(client, 'site')
  await expect.poll(() => open.getCurrentResult().data).toBeUndefined()
  stop()
})

it('сменилась роль: открытый экран перечитан, остальное по сайту забыто', async () => {
  const client = new QueryClient()
  let loaded = 0
  const open = new QueryObserver(client, {
    queryKey: queryKeys.pages('site'),
    queryFn: async () => ++loaded,
  })
  const stop = open.subscribe(() => {})
  client.setQueryData(queryKeys.lead('site', 'one'), 'Анна')
  client.setQueryData(queryKeys.me, 'я')
  await switchSiteRole(client, 'site')
  expect(client.getQueryData(queryKeys.lead('site', 'one'))).toBeUndefined()
  expect(client.getQueryData(queryKeys.me)).toBeUndefined()
  expect(loaded).toBeGreaterThan(0)
  stop()
})
