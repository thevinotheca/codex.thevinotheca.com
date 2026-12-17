// The common list of countries and regions, read as the entry form and the
// Atlas need it. Pure: the list is handed in, so the tests read the file
// themselves, with no bundler to import the JSON for them. common.ts binds
// these to the carried file.
//
// One level: a country, then its regions. A region the list lacks is
// recorded as typed, under Other, and has no place on the map until the
// operator adds it to the list under that same name.

export interface CommonRegion {
  name: string
  lat: number
  lng: number
  from: string
}

export type CommonList = Record<string, CommonRegion[]>

// What the two drop-downs offer last. Never stored: a wine recorded under
// Other stores the name the member typed.
export const OTHER = 'Other'

export const REQUEST_ADDRESS = 'hello@thevinotheca.com'

const byName = (a: string, b: string) => a.localeCompare(b, 'en')

export function countriesOf(list: CommonList): string[] {
  return Object.keys(list).sort(byName)
}

export function regionsOf(list: CommonList, country: string): string[] {
  return (list[country] ?? []).map((r) => r.name).sort(byName)
}

// Every region with its place, for the Atlas.
export function placesOf(list: CommonList): [string, { lat: number; lng: number }][] {
  return Object.values(list).flatMap((regions) =>
    regions.map((r) => [r.name, { lat: r.lat, lng: r.lng }] as [string, { lat: number; lng: number }]),
  )
}

// How a stored value stands against what a drop-down offers: nothing
// chosen, one of the options, or Other with the value as typed.
export function choiceOf(value: string, options: string[]): string {
  if (value === '') return ''
  return options.includes(value) ? value : OTHER
}

// The letter a member sends to ask for a region. Opened in their own mail
// program; nothing is sent or stored by the application.
export function requestHref(country: string, region: string): string {
  const subject = `Region request: ${region.trim()}`
  const body = `Please add this region to the list.\n\nCountry: ${country.trim()}\nRegion: ${region.trim()}\n`
  return `mailto:${REQUEST_ADDRESS}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`
}
