import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Legend,
  LinearScale,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js'
import type { Entry } from '../entries/index.ts'
import { COLOUR_LABELS, colourOf, type Colour } from '../reference/grapes.ts'
import classifications from '../reference/region-classifications.json'
import { collectionOf, ENTRIES, worldsOf, type Collection as Views, type Count, type Mean } from './views.ts'

// The Collection: the book's six counts and two means, drawn as a section of
// the Book's page beneath the book, at every width. It is given the entries
// the Book has read and does not read them again; below the entry threshold
// it states the number it opens at and draws nothing else.
//
// The colour view reads each entry's stored colour. The grape view colours
// each grape by the carried catalogue and the region view each region by the
// carried classifications; a name either does not resolve is drawn in a
// neutral of its own.

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, Legend, LinearScale, Tooltip)

const WORLDS = worldsOf(classifications)

const wines = (n: number) => `${n} ${n === 1 ? 'wine' : 'wines'}`

// The carried palette, read off the document so the canvas draws in it.
function tones() {
  const css = getComputedStyle(document.documentElement)
  const token = (name: string) => css.getPropertyValue(name).trim()
  return {
    house: token('--wine'),
    light: token('--wine-light'),
    neutral: token('--ink-faint'),
    ink: token('--ink-soft'),
    deep: token('--ink'),
    muted: token('--ink-muted'),
    rule: token('--rule-soft'),
    paper: token('--paper-raised'),
  }
}

// Leaf colours where the carried palette has no tone of its own.
const COLOUR_TONES: Record<Colour, string> = {
  red: '#7B1E2D',
  white: '#C9A227',
  sparkling: '#E5C04D',
  rosé: '#E89A9E',
}
const SPARKLING = '#C9A35B'
const ROSE = '#C17A8A'
const MEAN_COUNTRY = '#3D5A5F'
const MEAN_GRAPE = '#6B4A2D'

const SANS = { family: 'DM Sans', size: 11 }
const LABEL = { family: 'DM Sans', size: 11, weight: '500' }
const MONO = { family: 'JetBrains Mono', size: 10 }

const ROW = 22
const TALL = (bars: number) => Math.max(240, bars * ROW + 40)

type Config = ChartConfiguration<'bar' | 'doughnut'>

function tooltip(t: ReturnType<typeof tones>) {
  return { backgroundColor: t.deep, titleFont: SANS, bodyFont: SANS, padding: 10 }
}

function columns(count: Count, colour: string, t: ReturnType<typeof tones>): Config {
  return {
    type: 'bar',
    data: {
      labels: count.bars.map((b) => b.label),
      datasets: [{ data: count.bars.map((b) => b.count), backgroundColor: colour, borderRadius: 1 }],
    },
    options: {
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltip(t), callbacks: { label: (c) => wines(c.parsed.y as number) } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: t.muted, font: MONO, autoSkip: true, maxRotation: 0 } },
        y: { grid: { color: t.rule }, beginAtZero: true, ticks: { color: t.muted, font: MONO, precision: 0 } },
      },
    },
  }
}

function rows(count: Count, colours: string[] | string, t: ReturnType<typeof tones>): Config {
  return {
    type: 'bar',
    data: {
      labels: count.bars.map((b) => b.label),
      datasets: [{ data: count.bars.map((b) => b.count), backgroundColor: colours, borderRadius: 1, barThickness: 14 }],
    },
    options: {
      indexAxis: 'y',
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...tooltip(t), callbacks: { label: (c) => wines(c.parsed.x as number) } },
      },
      scales: {
        x: { grid: { color: t.rule }, beginAtZero: true, ticks: { color: t.muted, font: MONO, precision: 0 } },
        y: { grid: { display: false }, ticks: { color: t.ink, font: LABEL, autoSkip: false } },
      },
    },
  }
}

// The adjusted means, on the leaf's axis: it suggests 9.0 to 10.0 rather
// than fixing it, so a record whose ratings run lower still fits. The
// tooltip gives the adjusted mean, then the raw mean with its count.
function means(mean: Mean, colour: string, t: ReturnType<typeof tones>): Config {
  return {
    type: 'bar',
    data: {
      labels: mean.bars.map((b) => b.label),
      datasets: [{ data: mean.bars.map((b) => b.mean), backgroundColor: colour, borderRadius: 1, barThickness: 14 }],
    },
    options: {
      indexAxis: 'y',
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...tooltip(t),
          callbacks: {
            label: (c) => [
              `adjusted: ${mean.bars[c.dataIndex].mean.toFixed(2)}`,
              `raw avg:  ${mean.bars[c.dataIndex].raw.toFixed(2)}  (n=${mean.bars[c.dataIndex].count})`,
            ],
          },
        },
      },
      scales: {
        x: {
          grid: { color: t.rule },
          beginAtZero: false,
          suggestedMin: 9.0,
          suggestedMax: 10,
          ticks: { color: t.muted, font: MONO, callback: (v) => Number(v).toFixed(1) },
        },
        y: { grid: { display: false }, ticks: { color: t.ink, font: LABEL, autoSkip: false } },
      },
    },
  }
}

function doughnut(count: Count, t: ReturnType<typeof tones>): Config {
  return {
    type: 'doughnut',
    data: {
      labels: count.bars.map((b) => COLOUR_LABELS[b.label as Colour] ?? b.label),
      datasets: [{
        data: count.bars.map((b) => b.count),
        backgroundColor: count.bars.map((b) => COLOUR_TONES[b.label as Colour] ?? t.neutral),
        borderColor: t.paper,
        borderWidth: 2,
      }],
    },
    options: {
      maintainAspectRatio: false,
      cutout: '62%',
      plugins: {
        legend: { position: 'bottom', labels: { color: t.ink, font: SANS, padding: 10, boxWidth: 10, boxHeight: 10 } },
        tooltip: { ...tooltip(t), callbacks: { label: (c) => wines(c.parsed as number) } },
      },
    },
  }
}

function configsOf(v: Views) {
  const t = tones()
  const grape = (g: string) => {
    const c = colourOf(g)
    if (c === 'red') return t.house
    if (c === 'white') return t.light
    if (c === 'sparkling') return SPARKLING
    if (c === 'rosé') return ROSE
    return t.neutral
  }
  const region = (r: string) => {
    const w = WORLDS.get(r)
    if (w === 'Old World') return t.house
    if (w === 'New World') return t.light
    return t.neutral
  }
  return {
    ratings: columns(v.ratings, t.house, t),
    colours: doughnut(v.colours, t),
    vintages: columns(v.vintages, t.house, t),
    countries: rows(v.countries, t.house, t),
    regions: rows(v.regions, v.regions.bars.map((b) => region(b.label)), t),
    grapes: rows(v.grapes, v.grapes.bars.map((b) => grape(b.label)), t),
    byCountry: means(v.byCountry, MEAN_COUNTRY, t),
    byGrape: means(v.byGrape, MEAN_GRAPE, t),
  }
}

function Canvas({ config, height }: { config: Config; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let chart: Chart<'bar' | 'doughnut'> | undefined
    let live = true
    // Drawn once the faces have loaded, so the labels are set in them.
    document.fonts.ready.then(() => {
      if (live && ref.current) chart = new Chart(ref.current, config)
    })
    return () => {
      live = false
      chart?.destroy()
    }
  }, [config])
  return (
    <div className="chart-wrap" style={height ? { height } : undefined}>
      <canvas ref={ref} />
    </div>
  )
}

function Card({ title, sub, tall, children, lines }: {
  title: ReactNode
  sub?: ReactNode
  tall?: boolean
  children: ReactNode
  lines?: (string | false)[]
}) {
  return (
    <section className={tall ? 'chart-card chart-card-tall' : 'chart-card'}>
      <h3 className="chart-title">{title}</h3>
      {sub && <p className="chart-sub">{sub}</p>}
      {children}
      {lines?.filter(Boolean).map((line) => <p key={line as string} className="chart-unnamed">{line}</p>)}
    </section>
  )
}

const unnamed = (n: number, what: string) => n > 0 && `${wines(n)} with no ${what} recorded`

function Drawn({ views }: { views: Views }) {
  const c = useMemo(() => configsOf(views), [views])
  return (
    <>
      <div className="chart-hero">
        <Card title="Rating distribution" sub="highest on the left, descending">
          <Canvas config={c.ratings} />
        </Card>
        <Card title="By colour" sub="share of wines by style" lines={[unnamed(views.colours.unnamed, 'colour')]}>
          <Canvas config={c.colours} />
        </Card>
        <Card title="Vintage distribution" sub="tasted wines by harvest year">
          <Canvas config={c.vintages} />
        </Card>
      </div>

      <Card title="All countries" sub="every country in the codex, ordered by count" tall
        lines={[unnamed(views.countries.unnamed, 'country')]}>
        <Canvas config={c.countries} height={TALL(views.countries.bars.length)} />
      </Card>

      <Card title="All regions" tall lines={[unnamed(views.regions.unnamed, 'region')]}
        sub={<><span className="chart-key chart-key-house">Old World</span> in deep bordeaux · <span className="chart-key chart-key-light">New World</span> in lighter bordeaux · unclassified in grey</>}>
        <Canvas config={c.regions} height={TALL(views.regions.bars.length)} />
      </Card>

      <Card title="All grape categories" tall lines={[unnamed(views.grapes.unnamed, 'grape')]}
        sub={<><span className="chart-key chart-key-house">red grapes</span> in deep bordeaux · <span className="chart-key chart-key-light">white grapes</span> in lighter bordeaux · <span className="chart-key" style={{ color: SPARKLING }}>sparkling</span> · <span className="chart-key" style={{ color: ROSE }}>rosé</span> · unresolved in grey</>}>
        <Canvas config={c.grapes} height={TALL(views.grapes.bars.length)} />
      </Card>

      <Card title={<>Average rating by country <span className="chart-title-note">— shrinkage-adjusted</span></>} tall
        sub={<>Bayesian-shrunk mean (m=5) to reduce small-sample bias — <span className="hint-pointer">hover a bar for the raw score</span><span className="hint-touch">tap a bar for the raw score</span></>}
        lines={[unnamed(views.byCountry.unnamed, 'country')]}>
        <Canvas config={c.byCountry} height={TALL(views.byCountry.bars.length)} />
      </Card>

      <Card title={<>Average rating by grape / category <span className="chart-title-note">— shrinkage-adjusted</span></>} tall
        sub="Bayesian-shrunk mean (m=5) — small-n categories get pulled toward the global mean"
        lines={[unnamed(views.byGrape.unnamed, 'grape')]}>
        <Canvas config={c.byGrape} height={TALL(views.byGrape.bars.length)} />
      </Card>
    </>
  )
}

export default function CollectionSection({ entries }: { entries: Entry[] }) {
  const views = useMemo(
    () => (entries.length >= ENTRIES ? collectionOf(entries) : undefined),
    [entries],
  )
  return (
    <section className="section">
      <div className="section-head">
        <h2>The <em>collection</em></h2>
        <div className="section-sub">— ratings, origins, and patterns</div>
      </div>
      {views ? <Drawn views={views} /> : (
        <p className="book-line">The Collection opens at ten wines.</p>
      )}
    </section>
  )
}
