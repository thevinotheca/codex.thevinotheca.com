import type { Entry } from '../entries/entry.ts'

// The Atlas, computed in memory over the loaded book. The stored region is
// joined against the carried lookup exactly, byte for byte: nothing is
// trimmed, folded or aliased, and a region the lookup does not hold resolves
// to nothing rather than to a parent's place. The join is transient; no
// coordinate is written to the store. An entry whose region does not
// resolve, no region included, is unplaced. A placed entry whose grape
// resolves to no colour is still placed, and drawn in the neutral colour.

export interface Place {
  lat: number
  lng: number
}

export type Lookup = ReadonlyMap<string, Place>

export interface Pin extends Place {
  entry: Entry
  colour?: string
}

export interface AtlasData {
  wines: number
  pins: Pin[]
  // Wines whose region could not be resolved.
  unplaced: number
}

// The carried file merged with the additions, less each _source key. The
// carried file is spread last and wins on collision.
export function lookupOf(carried: Record<string, unknown>, additions: Record<string, unknown> = {}): Lookup {
  return new Map(
    Object.entries({ ...additions, ...carried }).filter(([key]) => key !== '_source') as [string, Place][],
  )
}

// Position 177. Every region resolves to one coordinate — 64 of the record's
// 65 do — so wines from the same region land on the same point and stack.
// The offset scatters them within the region, seeded from the entry's id so
// that a wine sits in the same place at every load. The magnitude is the
// leaf's, ±0.075°, applied to a regional centroid and so degrading no
// precision that exists. When per-entry geocoding populates the entry's
// latitude and longitude, the offset is to be revisited: scattering a real
// address by eight kilometres is error rather than honesty.
const SPREAD = 0.15

export function offsetOf(id: string): [number, number] {
  let h = 0x811c9dc5
  for (let i = 0; i < id.length; i += 1) {
    h ^= id.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  const a = (h >>> 0) / 0x1_0000_0000
  const g = Math.imul(h ^ 0x9e3779b9, 0x85ebca6b)
  const b = (g >>> 0) / 0x1_0000_0000
  return [(a - 0.5) * SPREAD, (b - 0.5) * SPREAD]
}

// Where an entry stands, or undefined where its region does not resolve.
// The one test of whether a wine is placed, for the Atlas and the Book alike.
export function placeOf(entry: Entry, lookup: Lookup): Place | undefined {
  return entry.region === undefined ? undefined : lookup.get(entry.region)
}

export function atlasOf(
  entries: Entry[],
  lookup: Lookup,
  colourOf: (grape: string) => string | undefined,
): AtlasData {
  const pins: Pin[] = []
  for (const e of entries) {
    const place = placeOf(e, lookup)
    if (!place) continue
    const [dLat, dLng] = offsetOf(e.id)
    pins.push({
      entry: e,
      lat: place.lat + dLat,
      lng: place.lng + dLng,
      colour: e.grape === undefined ? undefined : colourOf(e.grape),
    })
  }
  return { wines: entries.length, pins, unplaced: entries.length - pins.length }
}

const wines = (n: number) => `${n} ${n === 1 ? 'wine' : 'wines'}`

// The unplaced line: a remainder where anything is placed, the whole record
// where nothing is, and absent where everything is.
export function unplacedLine(atlas: AtlasData): string | undefined {
  if (atlas.unplaced === 0) return undefined
  if (atlas.pins.length === 0) return `${wines(atlas.wines)}, none placed`
  return `${wines(atlas.unplaced)} not placed`
}
