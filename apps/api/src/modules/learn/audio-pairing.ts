import { learnAudioLimits } from '@averra/schema'
import { and, eq, gt } from 'drizzle-orm'
import type { Db } from '../../db/client'
import { learnAudioPairings } from '../../db/schema'
import { sha256 } from '../../secrets'
import { tokensRepo } from '../tokens/repo'

const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export function learnAudioPairing(db: Db) {
  return {
    async issue(siteId: string, createdBy: string) {
      const random = crypto.getRandomValues(new Uint8Array(8))
      const letters = Array.from(random, (byte) => alphabet[byte % alphabet.length]).join('')
      const code = `${letters.slice(0, 4)}-${letters.slice(4)}`
      const expiresAt = new Date(Date.now() + learnAudioLimits.pairingMs)
      const values = { codeHash: await sha256(code), expiresAt, createdBy }
      // Один свежий код на сайт, чтобы выпущенный взамен код сразу закрывал предыдущий.
      await db
        .insert(learnAudioPairings)
        .values({ siteId, ...values })
        .onConflictDoUpdate({ target: learnAudioPairings.siteId, set: values })
      return { code, expiresAt }
    },
    async exchange(code: string, name: string) {
      const hash = await sha256(code)
      return db.transaction(async (tx) => {
        // У двух одновременных запросов строку получит только тот, который удалил её первым.
        const [pairing] = await tx
          .delete(learnAudioPairings)
          .where(
            and(
              eq(learnAudioPairings.codeHash, hash),
              gt(learnAudioPairings.expiresAt, new Date()),
            ),
          )
          .returning({ siteId: learnAudioPairings.siteId, createdBy: learnAudioPairings.createdBy })
        if (!pairing) return undefined
        const computer = await tokensRepo(tx).create({
          siteId: pairing.siteId,
          name: `Озвучка: ${name}`,
          createdBy: pairing.createdBy ?? undefined,
          learnAudio: true,
        })
        return { token: computer.token, siteId: pairing.siteId }
      })
    },
  }
}
