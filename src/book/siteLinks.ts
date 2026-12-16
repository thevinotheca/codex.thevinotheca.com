// The row of links at the foot of the public site's pages, carried at the foot
// of a member's book as well, so that the two addresses read as one site. A
// member's book is at another address, so each link names the public site in
// full.

export type SiteLink = { label: string; href: string }

export const SITE_LINKS: SiteLink[] = [
  { label: 'Home', href: 'https://thevinotheca.com/' },
  { label: 'About', href: 'https://thevinotheca.com/about/' },
  { label: 'Share', href: 'https://thevinotheca.com/share/' },
  { label: 'Correspondence', href: 'mailto:hello@thevinotheca.com' },
  { label: 'GitHub', href: 'https://github.com/thevinotheca/thevinotheca.com' },
]
