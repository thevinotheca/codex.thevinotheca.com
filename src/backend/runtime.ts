import { useSyncExternalStore } from 'react'
import { syncedStore } from '../entries/index.ts'
import { onSession } from '../session/auth.ts'
import { Accounts, PRE_UPGRADE } from './accounts.ts'
import { backend } from './client.ts'
import { storedConsent } from './consent.ts'
import { Offer, type OfferState } from './offer.ts'
import { Profile, type ProfileState } from './profile.ts'
import { Synchroniser, type SyncState } from './reconcile.ts'

// The one synchroniser, and what starts it: a session appearing, a write
// through the seam, and the browser reporting the connection back. Nothing
// else, no interval, and no control for the member. Beside it, the offer of
// the pre-upgrade device record, what points the store at the signed-in
// account's database, and the member's profile, read as the session appears.

export const synchroniser = new Synchroniser(backend, syncedStore.device)

export const offer = new Offer(
  syncedStore.device,
  storedConsent(() => window.localStorage),
  PRE_UPGRADE,
  () => void synchroniser.request(),
)

// Out of the provider's auth callback before the client is used again: the
// callback runs while the client holds its session lock.
const afterCallback = () => new Promise<void>((r) => setTimeout(r, 0))

const accounts = new Accounts(syncedStore.device, synchroniser, offer, afterCallback)

// The member's name and place, for the Book's byline. Not synchronised.
export const profile = new Profile(backend, () => window.localStorage, afterCallback)

// Called before the application renders, so this listener is registered
// before the shell's and, on a sign-in, the store is pointed at the
// account's database before the screens are let through.
export function startSynchronisation(): () => void {
  const request = () => void synchroniser.request()
  const offWrite = syncedStore.onWrite(request)
  const offSession = onSession((state) => {
    const account = state.status === 'present' ? state.id : undefined
    void accounts.changed(account)
    void profile.changed(account)
  })
  window.addEventListener('online', request)
  return () => {
    offWrite()
    offSession()
    window.removeEventListener('online', request)
  }
}

export function useSync(): SyncState {
  return useSyncExternalStore(synchroniser.subscribe, synchroniser.getState)
}

export function useOffer(): OfferState {
  return useSyncExternalStore(offer.subscribe, offer.getState)
}

export function useProfile(): ProfileState {
  return useSyncExternalStore(profile.subscribe, profile.getState)
}
