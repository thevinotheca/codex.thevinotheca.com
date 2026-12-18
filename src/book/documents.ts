// The documents and the neighbouring pages the public Codex Vini names under
// its masthead, named here for a member's book as well, so that the two pages
// read alike. A member's book is at another address, so each link names the
// public site in full.

export type NamedLink = { label: string; href: string }

const SITE = 'https://thevinotheca.com'

export const DOCUMENTS: NamedLink[] = [
  { label: 'About', href: `${SITE}/chronicle/codex-vini/docs/about.pdf#page=1` },
  { label: 'Grapes', href: `${SITE}/library/inquiries/grape-affinities/docs/grape-reference.pdf#page=1` },
  { label: 'Regions', href: `${SITE}/library/inquiries/soul-of-wine/docs/layer2-descriptions.pdf#page=1` },
  { label: 'Region list', href: `${SITE}/chronicle/codex-vini/docs/region-list.pdf#page=1` },
  { label: 'Shrinkage', href: `${SITE}/chronicle/codex-vini/docs/shrinkage.pdf#page=1` },
]

export const ECOSYSTEM: NamedLink[] = [
  { label: 'Vinotheca', href: `${SITE}/` },
  { label: 'Region Affinities', href: `${SITE}/library/inquiries/region-affinities/` },
  { label: 'Vineyard Atlas', href: `${SITE}/library/maps/vineyard-atlas/` },
]

// The same two rows for the winemakers' book, as the public Codex Vinitorum
// names them, with the list of regions its entry form draws on.

export const MAKER_DOCUMENTS: NamedLink[] = [
  { label: 'About', href: `${SITE}/chronicle/codex-vinitorum/docs/about.pdf#page=1` },
  { label: 'Estates', href: `${SITE}/library/maps/maker-atlas/The_Maker_Atlas.pdf#page=1` },
  { label: 'Regions — Identity', href: `${SITE}/library/inquiries/soul-of-wine/docs/layer1-descriptions.pdf#page=1` },
  { label: 'Regions — Terroir', href: `${SITE}/library/inquiries/soul-of-wine/docs/layer2-descriptions.pdf#page=1` },
  { label: 'Region list', href: `${SITE}/chronicle/codex-vini/docs/region-list.pdf#page=1` },
  { label: 'Signals', href: `${SITE}/chronicle/codex-vinitorum/docs/signals.pdf#page=1` },
]

export const MAKER_ECOSYSTEM: NamedLink[] = [
  { label: 'Vinotheca', href: `${SITE}/` },
  { label: 'Vineyard Atlas', href: `${SITE}/library/maps/vineyard-atlas/` },
]
