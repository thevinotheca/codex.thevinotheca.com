import { useMemo } from 'react'
import { Canvas, Card } from '../collection/ChartCard.tsx'
import { columns, rows, TALL, tones, type Unit } from '../collection/chartKit.ts'
import { worldsOf } from '../collection/views.ts'
import type { Maker } from '../entries/index.ts'
import classifications from '../reference/region-classifications.json'
import { makerCollectionOf, MAKERS, type MakerCollection as Views } from './views.ts'

// The winemakers' Collection: the published leaf's six counts, drawn as a
// section of the book's page beneath the atlas. It is given the winemakers
// the book has read; below the threshold it states the number it opens at.
// Every bar counts entries. Nothing here is a mean, and no view orders the
// people by their signals.

const WORLDS = worldsOf(classifications)

const people: Unit = (n) => `${n} ${n === 1 ? 'winemaker' : 'winemakers'}`

const unnamed = (n: number, what: string) => n > 0 && `${people(n)} with no ${what} recorded`

function configsOf(v: Views) {
  const t = tones()
  const region = (r: string) => {
    const w = WORLDS.get(r)
    if (w === 'Old World') return t.house
    if (w === 'New World') return t.light
    return t.neutral
  }
  return {
    countries: rows(v.countries, t.house, t, people),
    regions: rows(v.regions, v.regions.bars.map((b) => region(b.label)), t, people),
    events: rows(v.events, t.house, t, people),
    years: columns(v.years, t.house, t, people),
    signals: columns(v.signals, t.house, t, people),
    combinations: rows(v.combinations, t.house, t, people),
  }
}

function Drawn({ views }: { views: Views }) {
  const c = useMemo(() => configsOf(views), [views])
  return (
    <>
      <div className="chart-hero chart-hero-pair">
        <Card title="By year" sub="encounters across time" lines={[unnamed(views.years.unnamed, 'date')]}>
          <Canvas config={c.years} />
        </Card>
        <Card title="Signal distribution" sub="entries carrying each signal">
          <Canvas config={c.signals} />
        </Card>
      </div>

      <Card title="By country" sub="winemakers met, by country" tall lines={[unnamed(views.countries.unnamed, 'country')]}>
        <Canvas config={c.countries} height={TALL(views.countries.bars.length)} />
      </Card>

      <Card title="By region" tall lines={[unnamed(views.regions.unnamed, 'region')]}
        sub={<><span className="chart-key chart-key-house">Old World</span> in deep bordeaux · <span className="chart-key chart-key-light">New World</span> in lighter bordeaux · unclassified in grey</>}>
        <Canvas config={c.regions} height={TALL(views.regions.bars.length)} />
      </Card>

      <Card title="By event" sub="where the encounters took place" tall lines={[unnamed(views.events.unnamed, 'event')]}>
        <Canvas config={c.events} height={TALL(views.events.bars.length)} />
      </Card>

      <Card title="Signal combinations" sub="how many entries carry which signals" tall>
        <Canvas config={c.combinations} height={TALL(views.combinations.bars.length)} />
      </Card>
    </>
  )
}

export default function MakerCollectionSection({ makers }: { makers: Maker[] }) {
  const views = useMemo(
    () => (makers.length >= MAKERS ? makerCollectionOf(makers) : undefined),
    [makers],
  )
  return (
    <section className="section">
      <div className="section-head">
        <h2>The <em>collection</em></h2>
        <div className="section-sub">— patterns across the codex</div>
      </div>
      {views ? <Drawn views={views} /> : (
        <p className="book-line">The Collection opens at ten winemakers.</p>
      )}
    </section>
  )
}
