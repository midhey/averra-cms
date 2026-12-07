import type { LearnAudioSettings } from '@averra/schema'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { learnKey, learnWrite } from './learn-api'

const audio = api.sites[':siteId'].learn.audio
export type AudioComputer = InferResponseType<typeof audio.computers.$get, 200>[number]
export type AudioPairing = InferResponseType<typeof audio.pairing.$post, 201>

const audioKey = (siteId: string) => [...learnKey(siteId), 'audio'] as const

export const learnAudioQuery = (siteId: string) =>
  queryOptions({
    queryKey: audioKey(siteId),
    refetchInterval: 15_000,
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

export async function saveAudioSettings(siteId: string, json: LearnAudioSettings) {
  return learnWrite(audio.settings.$put({ param: { siteId }, json }))
}

export async function issueAudioPairing(siteId: string) {
  const response = await audio.pairing.$post({ param: { siteId } })
  if (response.status !== 201) throw await apiRequestError(response)
  return response.json()
}

export function revokeAudioComputer(siteId: string, tokenId: string) {
  return learnWrite(audio.computers[':tokenId'].$delete({ param: { siteId, tokenId } }))
}

export function audioSampleUrl(siteId: string, key: string) {
  return audio.sample[':key'].$url({ param: { siteId, key } }).pathname
}

export function audioConnectorPath() {
  return api.learn.audio['connector.mjs'].$url().pathname
}
