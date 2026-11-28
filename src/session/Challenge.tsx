import { useEffect, useRef } from 'react'
import { loadTurnstile, SITE_KEY, type Turnstile } from './turnstile.ts'

// The widget, rendered into its own element. It reports what it holds: no
// token yet, a token, or a failure — the script not loading, the widget
// erring, or a challenge left unsolved until it timed out. An expired token
// returns it to holding none while the widget fetches another. A token is
// good for one request; the screen remounts this component to get a fresh
// one.

export type Check = { kind: 'pending' } | { kind: 'passed'; token: string } | { kind: 'failed' }

function Challenge({ onCheck }: { onCheck: (check: Check) => void }) {
  const container = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let live = true
    let turnstile: Turnstile | undefined
    let widget: string | null | undefined
    const report = (check: Check) => {
      if (live) onCheck(check)
    }

    loadTurnstile().then(
      (loaded) => {
        if (!live || !container.current) return
        turnstile = loaded
        try {
          widget = loaded.render(container.current, {
            sitekey: SITE_KEY,
            callback: (token) => report({ kind: 'passed', token }),
            'error-callback': () => {
              report({ kind: 'failed' })
              return true
            },
            'expired-callback': () => report({ kind: 'pending' }),
            'timeout-callback': () => report({ kind: 'failed' }),
          })
        } catch {
          widget = undefined
        }
        if (!widget) report({ kind: 'failed' })
      },
      () => report({ kind: 'failed' }),
    )

    return () => {
      live = false
      if (turnstile && widget) turnstile.remove(widget)
    }
  }, [onCheck])

  return <div ref={container} />
}

export default Challenge
