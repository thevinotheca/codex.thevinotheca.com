import common from './regions.common.json'
import { countriesOf, placesOf, regionsOf, type CommonList } from './places.ts'

// The common list bound to the carried file, for the entry form and the
// Atlas. Kept apart from places.ts, which the tests read without a bundler.

const LIST = common.countries as CommonList

export const COUNTRIES = countriesOf(LIST)

export const regionsIn = (country: string) => regionsOf(LIST, country)

export const COMMON_PLACES = placesOf(LIST)
