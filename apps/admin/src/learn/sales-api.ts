import type { LearnSalesQuery } from '@averra/schema'
import { queryOptions } from '@tanstack/react-query'
import type { InferResponseType } from 'hono/client'
import { api } from '../api'
import { apiRequestError } from '../errors'
import { personalData } from '../queries'
import { learnKey } from './learn-api'

export const salesApi = api.sites[':siteId'].learn.sales
export const paymentApi = salesApi.payments[':paymentId']
export type PaymentDetail = InferResponseType<typeof paymentApi.$get, 200>
export type PaymentRow = InferResponseType<typeof salesApi.payments.$get, 200>['items'][number]
export type ProductCatalog = InferResponseType<typeof salesApi.products.$get, 200>['catalog']
export type ProductRow = InferResponseType<typeof salesApi.products.$get, 200>['items'][number]
export type SalesSettings = InferResponseType<typeof salesApi.settings.$get, 200>

export const salesSettingsQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'sales-settings'],
    queryFn: async () => {
      const response = await salesApi.settings.$get({ param: { siteId } })
      if (!response.ok) throw await apiRequestError(response)
      return response.json()
    },
  })

export const productsQuery = (siteId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'products'],
    queryFn: async () => {
      const response = await salesApi.products.$get({ param: { siteId } })
      if (!response.ok) throw await apiRequestError(response)
      return response.json()
    },
  })

export const salesQuery = (siteId: string, filter: LearnSalesQuery) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'payments', filter],
    meta: personalData,
    queryFn: async ({ signal }) => {
      const response = await salesApi.payments.$get(
        { param: { siteId }, query: { ...filter, offset: String(filter.offset) } },
        { init: { signal } },
      )
      if (!response.ok) throw await apiRequestError(response)
      return response.json()
    },
  })

export const paymentQuery = (siteId: string, paymentId: string) =>
  queryOptions({
    queryKey: [...learnKey(siteId), 'payment', paymentId],
    meta: personalData,
    queryFn: async () => {
      const response = await paymentApi.$get({ param: { siteId, paymentId } })
      if (!response.ok) throw await apiRequestError(response)
      return response.json()
    },
  })
