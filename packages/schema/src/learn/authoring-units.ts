import { LearnDraftOrder, LearnPublishSeen } from './authoring'
import { LearnAccess } from './common'

export const LearnSelectedUnits = LearnDraftOrder.extend({
  ids: LearnDraftOrder.shape.ids.min(1, 'Выберите хотя бы один юнит'),
})
export const LearnUnitAccessDraft = LearnSelectedUnits.extend({ access: LearnAccess })
/** Публикация выбранных юнитов: seen — что видел человек (LearnPublishSeen), можно не присылать */
export const LearnPublishUnits = LearnSelectedUnits.extend({ seen: LearnPublishSeen.optional() })
