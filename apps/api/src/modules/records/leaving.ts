import type { Tx } from '../../mail/outbox'
import { liveRecordAddresses, recordAddresses } from '../shared/record-addresses'
import { type LinkDeps, linksConflict } from '../sites/link-uses'

/**
 * Что мешает убрать страницы этих записей с сайта: пункты шапки, редиректы, ссылки форм — те же
 * проверки, что при удалении страницы. gone — записи, у которых адреса не станет вовсе: пункт
 * шапки остался бы битым, даже если запись ещё не опубликована. Редиректам и формам мешают только
 * открытые страницы. Звать в транзакции, которая убирает, — после блокировок и до записи
 */
export async function leavingConflict(
  tx: Tx,
  siteId: string,
  { ids, gone = [] }: { ids: readonly string[]; gone?: readonly string[] },
  action: 'удалить её' | 'снять её с сайта',
  deps: LinkDeps,
) {
  const live = await liveRecordAddresses(tx, siteId, ids)
  const closed = new Set(gone)
  for (const { record } of live) closed.delete(record)
  const removed = [
    ...live,
    ...(closed.size === 0 ? [] : await recordAddresses(tx, siteId)).flatMap(
      ({ record, slug, title }) => (closed.has(record) ? [{ slug, title, addresses: [slug] }] : []),
    ),
  ]
  const words = {
    subject:
      removed.length === 1 && removed[0]
        ? `Запись «${removed[0].title}»`
        : `Запись из этого типа (${removed.length})`,
    allowed:
      action === 'удалить её' ? 'запись можно будет удалить' : 'её можно будет снять с сайта',
    action,
  }
  return linksConflict(tx, siteId, { removed, live }, words, deps)
}
