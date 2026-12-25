import type { LearnAudioVoice } from '@averra/schema'
import { sql } from 'drizzle-orm'
import {
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { sites } from './sites'
import { apiTokens, users } from './users'

// Learn: озвучка фраз

export const learnAudio = pgTable(
  'learn_audio',
  {
    siteId: uuid()
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    phraseHash: text().notNull(),
    voice: text().$type<LearnAudioVoice>().notNull(),
    language: text().notNull(),
    speed: doublePrecision().notNull(),
    text: text().notNull(),
    file: text().notNull(),
    mimeType: text().$type<'audio/ogg' | 'audio/mpeg'>().notNull(),
    durationMs: integer().notNull(),
    bytes: integer().notNull(),
    uploadedByToken: uuid().references(() => apiTokens.id, { onDelete: 'set null' }),
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    // С какого дня запись не нужна ни черновикам, ни урокам, ни истории; чистка удаляет через срок
    unusedSince: timestamp({ withTimezone: true }),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.key] }),
    index('learn_audio_phrase_idx').on(table.siteId, table.phraseHash),
    index('learn_audio_voice_idx').on(table.siteId, table.voice, table.speed),
    check('learn_audio_size_positive', sql`${table.durationMs} > 0 AND ${table.bytes} > 0`),
  ],
)

export const learnAudioPairings = pgTable(
  'learn_audio_pairings',
  {
    siteId: uuid()
      .primaryKey()
      .references(() => sites.id, { onDelete: 'cascade' }),
    codeHash: text().notNull(),
    expiresAt: timestamp({ withTimezone: true }).notNull(),
    createdBy: uuid().references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [uniqueIndex('learn_audio_pairings_code_idx').on(table.codeHash)],
)
