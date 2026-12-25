import {
  DRAFT_CHANGED_CODE,
  LOOK_LOCKED_CODE,
  NO_SITE_ACCESS_CODE,
  PAID_ACCESS_CODE,
} from '@averra/schema'

export type Issue = { path: string; message: string }

/** 403 участнику, у которого доступ только к другому сайту базы (старые базы разработки) */
export const NO_INSTALLATION_SITE_ACCESS =
  'Нет доступа к сайту этой установки: попросите владельца пригласить вас'

/** Нет доступа к сайту установки: код NO_SITE_ACCESS_CODE — админка предложит «Выйти» */
export const noSiteAccess = () => ({
  error: { code: NO_SITE_ACCESS_CODE, message: NO_INSTALLATION_SITE_ACCESS },
})

/** 403: вид шапки или подвала меняет владелец; код LOOK_LOCKED_CODE — админка подтянет новый вид */
export const lookLocked = (message: string) => ({ error: { code: LOOK_LOCKED_CODE, message } })

/**
 * 409 — запрос правильный, но спорит с тем, что уже лежит в базе. issues с путём до поля,
 * как у ошибок проверки: админка покажет сообщение прямо у поля, которое надо поправить
 */
export const conflict = (message: string, issues: Issue[] = []) => ({
  error: { code: 'conflict', message, issues },
})

/**
 * 409 — черновик поменяли или удалили после того, как редактор его открыл. Код DRAFT_CHANGED_CODE:
 * админка предложит загрузить свежую версию, а не покажет обычный конфликт
 */
export const draftChanged = (message: string, issues: Issue[] = []) => ({
  error: { code: DRAFT_CHANGED_CODE, message, issues },
})

/** 409 — публикация забрала бы у покупателей оплаченное: нужно подтверждение владельца */
export const paidAccessLost = (message: string) => ({
  error: { code: PAID_ACCESS_CODE, message },
})

/**
 * 428 — токен API (MCP) сохраняет черновик без версии. Людям и скриптам без токена версия по-прежнему
 * необязательна, а токен без неё затёр бы черновик, который человек правил после чтения агентом.
 * field — где ждут версию: ?version=, revision или updatedAt
 */
export const draftVersionRequired = (field: string) => ({
  error: {
    code: 'draft_version_required',
    message: `Токену API нужно передать версию черновика (${field}): прочитайте черновик и пришлите версию из ответа`,
    issues: [{ path: field, message: 'Передайте версию черновика из последнего чтения' }],
  },
})

/**
 * 503 — действию нужна почта, а она не настроена (нет SMTP_*). Так отвечают сброс пароля,
 * приглашения и всё, что без письма не имеет смысла: честно, а не «готово», которое не придёт
 */
export const mailDisabled = (reason: string) => ({
  error: { code: 'mail_disabled', message: reason },
})

/**
 * 409 — настройки SMTP в админке не поменять: их решило окружение API (SMTP_*, MAIL_TRANSPORT)
 * или нет ключа шифрования MAIL_ENCRYPTION_KEY. message объясняет, что сделать
 */
export const mailSettingsLocked = (message: string) => ({
  error: { code: 'mail_settings_locked', message },
})

/**
 * 409 — «Сохранить» пришло с итогом проверки, но проверяли другие настройки (поменяли поле или
 * пароль после проверки), другой владелец, или проверка устарела
 */
export const checkStale = () => ({
  error: {
    code: 'check_stale',
    message:
      'Проверка подключения была для других настроек или устарела (её итог живёт 15 минут). ' +
      'Проверьте подключение ещё раз — или сохраните без проверки',
  },
})

/** Почему ссылка приглашения не работает. not_found — нет такого или токен не совпал */
export type InvitationProblem = 'not_found' | 'used' | 'revoked' | 'expired'

const invitationMessages: Record<InvitationProblem, string> = {
  not_found: 'Приглашение не найдено. Откройте ссылку из письма целиком или попросите новое',
  used: 'Приглашение уже принято. Войдите в админку своей почтой и паролем',
  revoked: 'Приглашение отозвано. Если доступ всё же нужен, попросите владельца прислать новое',
  expired: 'Срок приглашения истёк. Попросите владельца сайта прислать новое',
}

/**
 * Ссылка приглашения не действует. Нет такого — 404, а принятое, отозванное и истёкшее —
 * 410 Gone: приглашение было, но больше не работает. Код говорит админке, что именно
 */
export const invitationError = (problem: InvitationProblem) =>
  ({
    status: problem === 'not_found' ? 404 : 410,
    body: { error: { code: `invitation_${problem}`, message: invitationMessages[problem] } },
  }) as const
