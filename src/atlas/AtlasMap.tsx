import { useEffect, useRef } from 'react'
import {
  circleMarker,
  divIcon,
  latLngBounds,
  map as leafletMap,
  markerClusterGroup,
  tileLayer,
  type CircleMarker,
  type Map as LeafletMap,
  type MarkerClusterGroup,
} from 'leaflet'
import 'leaflet.markercluster'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster/dist/MarkerCluster.css'

// The map both books draw their atlas on. It knows nothing of what a pin
// stands for: each book hands it marks, a place with a size, a class and
// the popup already written, and says which of them are showing.
//
// The map opens fitted to the record's pins; one pin opens at a regional
// radius rather than at the street, and none opens at the named default
// view. Filtering changes the pins and leaves the view where the member put
// it; a change of the fit token fits it again. A record named by focus is
// brought to its own place, and its cluster and popup opened.
//
// The basemap is CARTO's Positron raster tiles, served under a
// non-commercial key; self-hosted Protomaps on R2 is the destination, and
// the entity is its trigger. The tiles are the page's only outbound flow.

export interface Mark {
  id: string
  lat: number
  lng: number
  radius: number
  className: string
  // HTML, every member-entered value in it already escaped.
  popup: string
}

const TILES =
  'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?key=cb1_3ht4_1_da31ec5ffb0f8d25a53567d6'
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors ' +
  '&copy; <a href="https://carto.com/">CARTO</a>'

// The view with nothing to fit: the world, whole.
const DEFAULT_VIEW = { center: [20, 0] as [number, number], zoom: 2 }

// The closest the fit comes: a region and its neighbours, not a street.
const PLACE_ZOOM = 7

// The map, for either book. Made once and kept: the pins are drawn afresh
// when the record changes, and put on or taken off as the filters change.
function AtlasMap({ pins, shown, focus, call, fit }: {
  pins: readonly Mark[]
  shown: ReadonlySet<string>
  focus: string | null
  call: string | null
  fit: string
}) {
  const boxRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<LeafletMap>(null)
  const clusterRef = useRef<MarkerClusterGroup>(null)
  const markersRef = useRef(new Map<string, CircleMarker>())

  useEffect(() => {
    if (!boxRef.current) return
    const view = leafletMap(boxRef.current, { zoomControl: true, worldCopyJump: true })
    view.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)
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
    viewRef.current = view
    clusterRef.current = cluster
    return () => {
      viewRef.current = null
      clusterRef.current = null
      view.remove()
    }
  }, [])

  // The record's pins, each drawn once.
  useEffect(() => {
    const markers = new Map<string, CircleMarker>()
    for (const pin of pins) {
      markers.set(
        pin.id,
        circleMarker([pin.lat, pin.lng], { radius: pin.radius, className: pin.className }).bindPopup(pin.popup, {
          className: 'wine-popup',
        }),
      )
    }
    markersRef.current = markers
  }, [pins])

  // The pins of the wines showing, and no others.
  useEffect(() => {
    const cluster = clusterRef.current
    if (!cluster) return
    cluster.clearLayers()
    cluster.addLayers([...markersRef.current].filter(([id]) => shown.has(id)).map(([, marker]) => marker))
  }, [pins, shown])

  // What the address asks for, as of the last render, for the fit to read.
  const focusRef = useRef(focus)
  useEffect(() => {
    focusRef.current = focus
  })

  // The fit, over the whole record: as the map opens, when the record
  // changes, at Reset and at Whole map. An open popup is closed, since the
  // fit would bring it back into view.
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.closePopup()
    // Where a wine is about to be opened in the same pass, the fit is set
    // without animation: an animated fit still running would end after the
    // wine's own view was set, and take the map back from it.
    const opening = focusRef.current !== null && markersRef.current.has(focusRef.current)
    if (pins.length === 0) view.setView(DEFAULT_VIEW.center, DEFAULT_VIEW.zoom)
    else {
      view.fitBounds(latLngBounds(pins.map((p) => [p.lat, p.lng])), {
        padding: [48, 48],
        maxZoom: PLACE_ZOOM,
        animate: !opening,
      })
    }
  }, [pins, fit])

  // A wine named and showing opens on its own place, unanimated, so the
  // whole record is never drawn first; zoomToShowLayer then goes the rest
  // of the way. Once for each time the address names it: a filter changed
  // afterwards moves the pins and not the view.
  const shownRef = useRef(shown)
  useEffect(() => {
    shownRef.current = shown
  })
  useEffect(() => {
    const view = viewRef.current
    const cluster = clusterRef.current
    const marker = focus === null ? undefined : markersRef.current.get(focus)
    if (!view || !cluster || !marker || focus === null || !shownRef.current.has(focus)) return
    let live = true
    view.setView(marker.getLatLng(), PLACE_ZOOM, { animate: false })
    cluster.zoomToShowLayer(marker, () => live && marker.openPopup())
    return () => {
      live = false
    }
  }, [pins, focus, call])

  return <div className="atlas-map" ref={boxRef} />
}

export default AtlasMap
