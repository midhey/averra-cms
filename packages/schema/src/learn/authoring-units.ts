import { LearnDraftOrder, LearnPublishDraft } from './authoring'
import { LearnAccess } from './common'

export const LearnSelectedUnits = LearnDraftOrder.extend({
  ids: LearnDraftOrder.shape.ids.min(1, 'Выберите хотя бы один юнит'),
})
export const LearnUnitAccessDraft = LearnSelectedUnits.extend({ access: LearnAccess })
/** Публикация выбранных юнитов: seen и paid — как у публикации курса (LearnPublishDraft) */
export const LearnPublishUnits = LearnSelectedUnits.extend(LearnPublishDraft.shape)
