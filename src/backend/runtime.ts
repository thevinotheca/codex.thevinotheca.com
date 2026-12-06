import { useSyncExternalStore } from 'react'
import { syncedStore } from '../entries/index.ts'
import { onSession } from '../session/auth.ts'
import { Accounts, PRE_UPGRADE } from './accounts.ts'
import { backend } from './client.ts'
import { storedConsent } from './consent.ts'
import { Offer, type OfferState } from './offer.ts'
import { Synchroniser, type SyncState } from './reconcile.ts'

// The one synchroniser, and what starts it: a session appearing, a write
// through the seam, and the browser reporting the connection back. Nothing
// else, no interval, and no control for the member. Beside it, the offer of
// the pre-upgrade device record, and what points the store at the signed-in
// account's database.

export const synchroniser = new Synchroniser(backend, syncedStore.device)

export const offer = new Offer(
  syncedStore.device,
  storedConsent(() => window.localStorage),
  PRE_UPGRADE,
  () => void synchroniser.request(),
)

// Out of the provider's auth callback before the client is used again: the
// callback runs while the client holds its session lock.
const accounts = new Accounts(syncedStore.device, synchroniser, offer, () => new Promise((r) => setTimeout(r, 0)))

// Called before the application renders, so this listener is registered
// before the shell's and, on a sign-in, the store is pointed at the
// account's database before the screens are let through.
export function startSynchronisation(): () => void {
  const request = () => void synchroniser.request()
  const offWrite = syncedStore.onWrite(request)
  const offSession = onSession((state) => {
    void accounts.changed(state.status === 'present' ? state.id : undefined)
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
