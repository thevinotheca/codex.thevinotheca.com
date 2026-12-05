import regions from '../reference/regions.json'
import additions from '../reference/regions.additions.json'
import { lookupOf } from './pins.ts'

// The one lookup, built once from the carried file and its additions, for
// the Atlas that places the wines and the Book that asks whether a wine can
// be shown there. Kept apart from pins.ts, which the tests read without a
// bundler to import the JSON for them.
export const LOOKUP = lookupOf(regions, additions)
