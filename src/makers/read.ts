import { VINITORUM, entryStore, type Maker } from '../entries/index.ts'

// Every winemaker in the codex, read through the seam a page at a time, as
// the wines are: the whole book is read before any screen filters, orders
// or groups it. An identifier that names a wine names no winemaker.

const PAGE_SIZE = 100

export async function readMakers(): Promise<Maker[]> {
  const makers: Maker[] = []
  let cursor: string | undefined
  do {
    const page = await entryStore.listEntries<Maker>(VINITORUM, { limit: PAGE_SIZE, cursor })
    makers.push(...page.entries)
    cursor = page.nextCursor
  } while (cursor !== undefined)
  return makers
}

export async function readMaker(id: string): Promise<Maker | undefined> {
  const maker = await entryStore.getEntry<Maker>(id)
  return maker?.codex === VINITORUM ? maker : undefined
}
