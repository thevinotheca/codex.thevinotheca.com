import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// The palette is the public site's, declared there in one file. The app
// cannot link that file, being built to stand on its own, so it carries
// the values: most in src/styles/vinotheca.css, a few in src/index.css.
// This test reads the public file as it is served and fails if a value
// the two share has come apart. Where the file cannot be reached (no
// network, or a sandbox that denies it) the comparison is skipped and
// says so; it never passes on a guess.

const SOURCE = 'https://thevinotheca.com/vinotheca-base.css'

// The app's name for a colour, and the public name it must equal.
const SHARED: Record<string, string> = {
  '--wine': '--wine',
  '--wine-dark': '--wine-dark',
  '--wine-light': '--wine-light',
  '--wine-tint': '--wine-tint',
  '--ink': '--ink',
  '--ink-soft': '--ink-soft',
  '--ink-faint': '--ink-faint',
  '--paper': '--paper',
  '--paper-raised': '--paper-raised',
  '--paper-deep': '--paper-deep',
  '--rule': '--rule-table',
  '--rule-soft': '--rule-table-soft',
  '--rule-deco': '--rule',
}

// Every literal colour a stylesheet declares for a custom property, the
// later declaration standing, as the cascade has it.
function declared(css: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const m of css.matchAll(/(--[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) {
    found.set(m[1], m[2].toUpperCase())
  }
  return found
}

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')

test('the palette the app carries is the public site\'s', async (t) => {
  let served: string
  try {
    const response = await fetch(SOURCE, { signal: AbortSignal.timeout(8000) })
    if (!response.ok) throw new Error(`status ${response.status}`)
    served = await response.text()
  } catch (cause) {
    t.skip(`${SOURCE} could not be read (${cause instanceof Error ? cause.message : String(cause)}); palette not compared`)
    return
  }

  const theirs = declared(served)
  // The shell's sheet comes after the carried one and overrides it.
  const ours = declared(read('../src/styles/vinotheca.css') + read('../src/index.css'))

  for (const [mine, source] of Object.entries(SHARED)) {
    assert.ok(theirs.has(source), `the public palette no longer declares ${source}`)
    assert.equal(ours.get(mine), theirs.get(source), `${mine} here differs from ${source} on the public site`)
  }
})
