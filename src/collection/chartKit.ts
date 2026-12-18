import type { ChartConfiguration } from 'chart.js'
import type { Count } from './views.ts'

// What the two books' collections draw with: the carried palette, the
// faces, and the two plain bar charts, upright and lying. A chart counts
// wines unless it is told what it counts.

export type Unit = (n: number) => string

export const wines: Unit = (n) => `${n} ${n === 1 ? 'wine' : 'wines'}`

export type Tones = ReturnType<typeof tones>

// The carried palette, read off the document so the canvas draws in it.
export function tones() {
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

export const SANS = { family: 'DM Sans', size: 11 }
export const LABEL = { family: 'DM Sans', size: 11, weight: '500' }
export const MONO = { family: 'JetBrains Mono', size: 10 }

const ROW = 22
export const TALL = (bars: number) => Math.max(240, bars * ROW + 40)

export type Config = ChartConfiguration<'bar' | 'doughnut'>

export function tooltip(t: Tones) {
  return { backgroundColor: t.deep, titleFont: SANS, bodyFont: SANS, padding: 10 }
}

export function columns(count: Count, colour: string, t: Tones, unit: Unit = wines): Config {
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
        tooltip: { ...tooltip(t), callbacks: { label: (c) => unit(c.parsed.y as number) } },
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: t.muted, font: MONO, autoSkip: true, maxRotation: 0 } },
        y: { grid: { color: t.rule }, beginAtZero: true, ticks: { color: t.muted, font: MONO, precision: 0 } },
      },
    },
  }
}

export function rows(count: Count, colours: string[] | string, t: Tones, unit: Unit = wines): Config {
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
        tooltip: { ...tooltip(t), callbacks: { label: (c) => unit(c.parsed.x as number) } },
      },
      scales: {
        x: { grid: { color: t.rule }, beginAtZero: true, ticks: { color: t.muted, font: MONO, precision: 0 } },
        y: { grid: { display: false }, ticks: { color: t.ink, font: LABEL, autoSkip: false } },
      },
    },
  }
}
