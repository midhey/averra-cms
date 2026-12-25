import { type LearnAudioSettingsInput, settingsVersion } from '@averra/schema'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { learnKey, learnWrite } from './learn-api'

const audio = api.sites[':siteId'].learn.audio
export type AudioComputer = InferResponseType<typeof audio.computers.$get, 200>[number]
export type AudioStatus = InferResponseType<typeof audio.$get, 200>
export type LessonAudio = InferResponseType<(typeof audio.lessons)[':lessonId']['$get'], 200>
export type AudioPairing = InferResponseType<typeof audio.pairing.$post, 201>

const audioKey = (siteId: string) => [...learnKey(siteId), 'audio'] as const

export const learnAudioQuery = (siteId: string) =>
  // Тип — явно: из refetchInterval, который смотрит на ответ, TypeScript его не выводит
  queryOptions<AudioStatus>({
    queryKey: audioKey(siteId),
    // Во время проверки и записи экран живой, в покое — редкий опрос
    refetchInterval: ({ state }) => {
      const { data } = state
      return data?.server?.state === 'checking' || data?.workers.length ? 4_000 : 15_000
    },
    queryFn: async ({ signal }) => {
      const response = await audio.$get({ param: { siteId } }, { init: { signal } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const audioComputersQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...audioKey(siteId), 'computers'],
    refetchInterval: 15_000,
    queryFn: async ({ signal }) => {
      const response = await audio.computers.$get({ param: { siteId } }, { init: { signal } })
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export const lessonAudioQuery = (siteId: string, lessonId: string) =>
  queryOptions<LessonAudio>({
    queryKey: [...audioKey(siteId), 'lessons', lessonId],
    refetchInterval: ({ state }) => {
      const { data } = state
      return data?.enabled && data.queued ? 4_000 : false
    },
    queryFn: async ({ signal }) => {
      const response = await audio.lessons[':lessonId'].$get(
        { param: { siteId, lessonId } },
        { init: { signal } },
      )
      if (response.status !== 200) throw await apiRequestError(response)
      return response.json()
    },
  })

export async function checkAudioServer(siteId: string) {
  const response = await audio.server.check.$post({ param: { siteId } })
  if (response.status !== 202) throw await apiRequestError(response)
  return response.json()
}

/** from — настройки, от которых шла правка: поменянные с тех пор не затрутся (409) */
export async function saveAudioSettings(
  siteId: string,
  json: LearnAudioSettingsInput,
  from: LearnAudioSettingsInput,
) {
  const query = { version: settingsVersion(from, Object.keys(json)) }
  return learnWrite(audio.settings.$put({ param: { siteId }, query, json }))
}

export async function issueAudioPairing(siteId: string) {
  const response = await audio.pairing.$post({ param: { siteId } })
  if (response.status !== 201) throw await apiRequestError(response)
  return response.json()
}

export function revokeAudioComputer(siteId: string, tokenId: string) {
  return learnWrite(audio.computers[':tokenId'].$delete({ param: { siteId, tokenId } }))
}

export function audioConnectorPath() {
  return api.learn.audio['connector.mjs'].$url().pathname
}
