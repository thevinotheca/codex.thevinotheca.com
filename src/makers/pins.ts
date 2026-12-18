import { offsetOf, type Lookup, type Place } from '../atlas/pins.ts'
import type { Maker } from '../entries/maker.ts'

// The winemakers' Atlas, computed in memory over the loaded book. A
// winemaker stands where their region does, joined against the carried
// lookup exactly as a wine's region is, and scattered within the region by
// the same seeded offset, so that several met in one region do not stack.
// Nothing about a pin varies with the signals: every pin is the same size
// and the same colour.

export interface MakerPin extends Place {
  maker: Maker
}

export interface MakerAtlas {
  makers: number
  pins: MakerPin[]
  unplaced: number
}

export function makerPlaceOf(maker: Maker, lookup: Lookup): Place | undefined {
  return maker.region === undefined ? undefined : lookup.get(maker.region)
}

export function makerAtlasOf(makers: Maker[], lookup: Lookup): MakerAtlas {
  const pins: MakerPin[] = []
  for (const maker of makers) {
    const place = makerPlaceOf(maker, lookup)
    if (!place) continue
    const [dLat, dLng] = offsetOf(maker.id)
    pins.push({ maker, lat: place.lat + dLat, lng: place.lng + dLng })
  }
  return { makers: makers.length, pins, unplaced: makers.length - pins.length }
}

const people = (n: number) => `${n} ${n === 1 ? 'winemaker' : 'winemakers'}`

export function makerUnplacedLine(atlas: MakerAtlas): string | undefined {
  if (atlas.unplaced === 0) return undefined
  if (atlas.pins.length === 0) return `${people(atlas.makers)}, none placed`
  return `${people(atlas.unplaced)} not placed`
}
