import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  circleMarker,
  divIcon,
  latLngBounds,
  map as leafletMap,
  markerClusterGroup,
  tileLayer,
  type CircleMarker,
} from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import { readBook } from '../book/read.ts'
import { colourOf } from '../reference/grapes.ts'
import { LOOKUP } from './lookup.ts'
import { atlasOf, unplacedLine, type AtlasData, type Pin } from './pins.ts'

// The Atlas: the whole book on a map, edge to edge inside the safe-area
// insets, with the back control and the unplaced line floating over the
// tiles. A pin is sized by rating and coloured by the wine's colour, from
// the grape. The view fits the pins; one pin opens at a regional radius
// rather than at the street, and none opens at the named default view.
// A wine named in the address, ?wine=<id>, opens instead on its own place,
// and from there its cluster opens and its popup with it. A wine with no
// pin, or an id naming none, opens on the fit as before.
//
// The basemap is CARTO's Positron raster tiles, served under a
// non-commercial key; self-hosted Protomaps on R2 is the destination, and
// the entity is its trigger. The tiles are the screen's only outbound flow.

const TILES =
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=cb1_3ht4_1_da31ec5ffb0f8d25a53567d6'
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors ' +
  '&copy; <a href="https://carto.com/">CARTO</a>'

// The view with nothing to fit: the world, whole, at phone width.
const DEFAULT_VIEW = { center: [20, 0] as [number, number], zoom: 2 }

// The closest the fit comes: a region and its neighbours, not a street.
const PLACE_ZOOM = 7

// Rating 0.0 to 10.0, as a radius in pixels.
const radius = (rating: number) => 4 + rating

// Every member-entered field goes into an HTML string, so every one is
// escaped, whichever are validated to safe patterns.
const escape = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// The popup: the leaf's contents, the member's fields and optionality. A
// pin always has a region, since atlasOf places none without one. Without
// a country the region stands alone; without a grape the line goes, dot
// and all; without a colour the dot is the neutral one; without a date the
// leaf's own dash. The date is drawn as stored.
function popupOf(pin: Pin): string {
  const e = pin.entry
  const place =
    escape(e.region ?? '') + (e.country === undefined ? '' : `<span class="sep">·</span>${escape(e.country)}`)
  const grape =
    e.grape === undefined
      ? ''
      : `<div class="popup-meta"><span class="dot pin-${pin.colour ?? 'none'}"></span>${escape(e.grape)}</div>`
  return (
    '<div class="popup">' +
    `<div class="popup-producer">${escape(e.producer)}</div>` +
    `<div class="popup-wine">${escape(e.wine)} · ${escape(e.vintage)}</div>` +
    `<div class="popup-meta">${place}</div>` +
    grape +
    `<div class="popup-rating"><strong>${e.rating.toFixed(1)}</strong> · tasted ${
      e.dateTasted === undefined ? '—' : escape(e.dateTasted)
    }</div>` +
    '</div>'
  )
}

function Atlas() {
  const [atlas, setAtlas] = useState<AtlasData>()
  const [failed, setFailed] = useState(false)
  const mapRef = useRef<HTMLDivElement>(null)
  const [search] = useSearchParams()
  const target = search.get('wine')

  useEffect(() => {
    let live = true
    readBook().then(
      (read) => live && setAtlas(atlasOf(read, LOOKUP, colourOf)),
      () => live && setFailed(true),
    )
    return () => {
      live = false
    }
  }, [])

  useEffect(() => {
    if (!atlas || !mapRef.current) return
    const view = leafletMap(mapRef.current, { zoomControl: false })
    tileLayer(TILES, { attribution: ATTRIBUTION, maxZoom: 18 }).addTo(view)
    const cluster = markerClusterGroup({
      maxClusterRadius: 45,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      iconCreateFunction: (c) => {
        const n = c.getChildCount()
        const size = n < 10 ? 30 : n < 30 ? 36 : 42
        return divIcon({
          html: `<div class="wine-cluster-dot" style="--n:${size}px">${n}</div>`,
          className: 'wine-cluster',
          iconSize: [size, size],
        })
      },
    })
    view.addLayer(cluster)
    const markers = new Map<string, CircleMarker>()
    for (const pin of atlas.pins) {
      const marker = circleMarker([pin.lat, pin.lng], {
        radius: radius(pin.entry.rating),
        className: `pin pin-${pin.colour ?? 'none'}`,
      })
        .bindPopup(popupOf(pin), { className: 'wine-popup' })
        .addTo(cluster)
      markers.set(pin.entry.id, marker)
    }
    // A wine with a pin opens on its own place, unanimated, so the whole
    // record is never drawn first; zoomToShowLayer then goes the rest of the
    // way. It needs a view already set, since it reads the map's zoom and the
    // cluster joins the map only when there is one.
    let live = true
    const marker = target === null ? undefined : markers.get(target)
    if (marker) {
      view.setView(marker.getLatLng(), PLACE_ZOOM, { animate: false })
      cluster.zoomToShowLayer(marker, () => live && marker.openPopup())
    } else if (atlas.pins.length === 0) view.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)
    else {
      const bounds = latLngBounds(atlas.pins.map((p) => [p.lat, p.lng]))
      view.fitBounds(bounds, { padding: [48, 48], maxZoom: PLACE_ZOOM })
    }
    return () => {
      live = false
      view.remove()
    }
  }, [atlas, target])

  const line = failed ? 'The book could not be opened.' : atlas && unplacedLine(atlas)

  return (
    <main className="atlas">
      <div className="atlas-map" ref={mapRef} />
      <Link className="atlas-chip atlas-back" to="/">‹ The Book</Link>
      {line && <p className="atlas-chip atlas-unplaced">{line}</p>}
    </main>
  )
}

export default Atlas
