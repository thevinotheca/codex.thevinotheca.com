import { validateFields, type Codex, type Entry, type EntryFields } from './entry.ts'
import { validateMaker, type Maker, type MakerFields } from './maker.ts'

// The two codices, and what differs between them wherever a record is
// written, patched, sent or read back: the fields it carries, the check it
// must pass, and the words for a record that has gone. Everything else about
// a record is the same in both, and the store, the synchroniser and the
// export read these and nothing else to tell them apart.

export const VINI: Codex = 'vini'
export const VINITORUM: Codex = 'vinitorum'

// Every codex the synchroniser carries.
export const CODICES: readonly Codex[] = [VINI, VINITORUM]

// A record of either codex.
export type AnyEntry = Entry | Maker

export interface CodexSpec {
  // The fields a draft may set and a patch may change, and the only ones the
  // wire carries beside the schema version.
  fields: readonly string[]
  validate(record: unknown): void
  // Said to a member whose edit reached a record deleted meanwhile.
  gone: string
}

const WINE: CodexSpec = {
  fields: [
    'producer',
    'wine',
    'vintage',
    'rating',
    'grape',
    'colour',
    'country',
    'region',
    'dateTasted',
    'latitude',
    'longitude',
  ],
  validate: (record) => validateFields(record as EntryFields),
  gone: 'This wine is no longer in your book.',
}

const MAKER: CodexSpec = {
  fields: [
    'name',
    'estate',
    'country',
    'region',
    'event',
    'dateMet',
    'feltCloseTo',
    'memorableEncounter',
    'stayedWithMe',
  ],
  validate: (record) => validateMaker(record as MakerFields),
  gone: 'This winemaker is no longer in your book.',
}

// A winemaker's record under vinitorum; a wine's under every other name, as
// the store has always taken them.
export function specOf(codex: Codex): CodexSpec {
  return codex === VINITORUM ? MAKER : WINE
}
