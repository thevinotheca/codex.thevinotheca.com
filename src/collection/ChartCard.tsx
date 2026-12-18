import { useEffect, useRef, type ReactNode } from 'react'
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
} from 'chart.js'
import type { Config } from './chartKit.ts'

// A chart on its canvas, and the card it stands in, for both books'
// collections.

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, Legend, LinearScale, Tooltip)

export function Canvas({ config, height }: { config: Config; height?: number }) {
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

export function Card({ title, sub, tall, children, lines }: {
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
