// Cloudflare Turnstile, the bot-mitigation widget on the sign-in and
// invitation screens.
//
// The script is loaded from Cloudflare's own address, as the provider
// requires: it carries no integrity hash and no version, being outside the
// rule that pins every other supply chain. The site key is the public half,
// the same in every build at every origin; it is committed here, as the
// backend's public values are, and nothing selects between keys. The secret
// is held in the auth provider's settings, a copy stands in the
// redeem-invitation function's environment, and it is nowhere in this
// repository.

export const SITE_KEY = '0x4AAAAAAGXMqJFMIYqZvV2J'

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js'

export interface RenderOptions {
  sitekey: string
  callback: (token: string) => void
  'error-callback': (code: string) => boolean
  'expired-callback': () => void
  'timeout-callback': () => void
}

export interface Turnstile {
  render(container: HTMLElement, options: RenderOptions): string | null | undefined
  remove(widget: string): void
}

declare global {
  interface Window {
    turnstile?: Turnstile
  }
}

let loading: Promise<Turnstile> | undefined

// The script is added once and shared by every widget. A load that fails is
// forgotten, script and all, so that trying again fetches it afresh.
export function loadTurnstile(): Promise<Turnstile> {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!loading) {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    loading = new Promise<Turnstile>((resolve, reject) => {
      script.addEventListener('load', () => {
        if (window.turnstile) resolve(window.turnstile)
        else reject(new Error('Turnstile loaded without its interface'))
      })
      script.addEventListener('error', () => reject(new Error('Turnstile did not load')))
    })
    loading.catch(() => {
      script.remove()
      loading = undefined
    })
    document.head.append(script)
  }
  return loading
}
