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
