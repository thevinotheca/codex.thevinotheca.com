import { SIGNAL_LABELS, SIGNALS, signalsOf, type Maker } from '../entries/maker.ts'
import type { Bar, Count } from '../collection/views.ts'

// The winemakers' Collection, computed in memory over the loaded book: the
// published leaf's six counts. A winemaker with no value for a grouping is
// counted in that view's unnamed line, as a wine is. There is no mean and no
// ranking here: nothing is rated, and the two signal views count marks and
// never order the people who carry them.

// The Collection opens at this many winemakers, as the wines' does at its
// own number.
export const MAKERS = 10

export interface MakerCollection {
  makers: number
  countries: Count
  regions: Count
  events: Count
  years: Count
  signals: Count
  combinations: Count
}

function byCount(a: Bar, b: Bar): number {
  return b.count - a.count || a.label.localeCompare(b.label)
}

function countBy(makers: Maker[], value: (m: Maker) => string | undefined): Count {
  const counts = new Map<string, number>()
  let unnamed = 0
  for (const m of makers) {
    const v = value(m)
    if (!v) unnamed++
    else counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return { bars: [...counts].map(([label, count]) => ({ label, count })).sort(byCount), unnamed }
}

// Every year a winemaker was met in, earliest first.
function yearsOf(makers: Maker[]): Count {
  const count = countBy(makers, (m) => m.dateMet?.slice(0, 4))
  return { ...count, bars: count.bars.sort((a, b) => a.label.localeCompare(b.label)) }
}

// The three signals in their own order, each with the number of entries
// that carry it; one never marked is drawn at nought.
function signalsCount(makers: Maker[]): Count {
  return {
    bars: SIGNALS.map((s) => ({ label: SIGNAL_LABELS[s], count: makers.filter((m) => m[s] === true).length })),
    unnamed: 0,
  }
}

export const NO_SIGNALS = 'No signal'

// Every combination of signals an entry carries, with how many entries
// carry exactly that one; those with none among them.
function combinationsOf(makers: Maker[]): Count {
  return countBy(makers, (m) => signalsOf(m).map((s) => SIGNAL_LABELS[s]).join(' + ') || NO_SIGNALS)
}

export function makerCollectionOf(makers: Maker[]): MakerCollection {
  return {
    makers: makers.length,
    countries: countBy(makers, (m) => m.country),
    regions: countBy(makers, (m) => m.region),
    events: countBy(makers, (m) => m.event),
    years: yearsOf(makers),
    signals: signalsCount(makers),
    combinations: combinationsOf(makers),
  }
}
