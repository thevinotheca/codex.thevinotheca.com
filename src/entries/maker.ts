import { localToday, type Kept } from './entry.ts'

// The winemaker entry: what a member records of one maker met. Flat, as the
// wine entry is, and with no free text: no biography and no note. There is
// no rating. Three signals stand in its place, each on or off by itself;
// they describe the meeting as the member found it, and they are never
// added up, ordered or drawn as a rank.

export interface MakerFields {
  name: string
  estate?: string
  country?: string
  region?: string
  event?: string
  dateMet?: string
  feltCloseTo?: boolean
  memorableEncounter?: boolean
  stayedWithMe?: boolean
}

export interface Maker extends MakerFields, Kept {}

export type MakerDraft = MakerFields & { id: string }

export type MakerPatch = Partial<MakerFields>

// The three signals, in the one order they are always drawn in.
export const SIGNALS = ['feltCloseTo', 'memorableEncounter', 'stayedWithMe'] as const

export type Signal = (typeof SIGNALS)[number]

export const SIGNAL_LABELS: Record<Signal, string> = {
  feltCloseTo: 'Felt close to',
  memorableEncounter: 'Memorable encounter',
  stayedWithMe: 'Stayed with me',
}

// A signal is on only where it is stored as true; absent and false are off.
export function signalsOf(maker: MakerFields): Signal[] {
  return SIGNALS.filter((signal) => maker[signal] === true)
}

// Whole sentences, drawn into the form's error line as they stand, as the
// wine entry's are. The form's own required field and date picker stop
// almost all of this first.
export function validateMaker(fields: MakerFields, today: string = localToday()): void {
  if (typeof fields.name !== 'string' || fields.name.trim() === '') {
    throw new Error('Name is required.')
  }
  for (const signal of SIGNALS) {
    const value = fields[signal]
    if (value !== undefined && typeof value !== 'boolean') {
      throw new Error(`${SIGNAL_LABELS[signal]} must be marked or not marked.`)
    }
  }
  const { dateMet } = fields
  if (
    dateMet !== undefined &&
    !(
      /^\d{4}-\d{2}-\d{2}$/.test(dateMet) &&
      !Number.isNaN(Date.parse(dateMet)) &&
      new Date(dateMet).toISOString().slice(0, 10) === dateMet
    )
  ) {
    throw new Error('Date met must be a real date, written YYYY-MM-DD.')
  }
  // A meeting has happened: no day after the member's own today.
  if (dateMet !== undefined && dateMet > today) {
    throw new Error('Date met cannot be in the future.')
  }
}
