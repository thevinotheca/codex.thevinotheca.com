// The marker the public site reads to learn that this browser has signed
// in, so that a member who opens Codex Vini there is taken to their own
// book and not shown the sample and its Sign in.
//
// It is a cookie because a cookie is the one thing two addresses under one
// name may both read. It says yes and nothing else: no token, no address,
// no account. The session itself stays where it was, held by the client for
// this address alone; nothing here can sign anyone in. It is written while
// a session stands and withdrawn when none does, so signing out withdraws
// it, and a session ended elsewhere withdraws it on the next visit.
//
// Off the site's own name, on a preview or a developer's machine, it is
// scoped to the host it is on and the public site never sees it.

export const MARKER = 'vt_member'

const SITE = 'thevinotheca.com'

// A year, which a browser may shorten: Safari keeps a cookie a page writes
// for a week. Each visit writes it again.
const KEPT = 60 * 60 * 24 * 365

// The cookie to write for a session that is present or absent, at a host.
export function markerOf(present: boolean, hostname: string): string {
  const onSite = hostname === SITE || hostname.endsWith(`.${SITE}`)
  return [
    `${MARKER}=${present ? '1' : ''}`,
    ...(onSite ? [`Domain=.${SITE}`] : []),
    'Path=/',
    `Max-Age=${present ? KEPT : 0}`,
    'Secure',
    'SameSite=Lax',
  ].join('; ')
}

// A status not yet known writes nothing: the client is still restoring the
// session, and withdrawing the marker then would withdraw it on every load.
export function setMarker(status: 'unknown' | 'absent' | 'present'): void {
  if (status === 'unknown') return
  document.cookie = markerOf(status === 'present', window.location.hostname)
}
