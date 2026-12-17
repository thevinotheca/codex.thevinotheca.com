import regions from '../reference/regions.json'
import additions from '../reference/regions.additions.json'
import { COMMON_PLACES } from '../reference/common.ts'
import { lookupOf, type Lookup } from './pins.ts'

// The one lookup, built once, for the Atlas that places the wines and the
// Book that asks whether a wine can be shown there. Kept apart from pins.ts,
// which the tests read without a bundler to import the JSON for them.
//
// The common list places every region the entry form offers. The carried
// file and its additions stand behind it, so a wine recorded before the
// common list, under a name the list does not hold, keeps the place it had;
// where both hold a name, the carried file's place stands, which is the
// place the common list took from it.
export const LOOKUP: Lookup = new Map([...COMMON_PLACES, ...lookupOf(regions, additions)])
