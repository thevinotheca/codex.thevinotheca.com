import { useSyncExternalStore } from 'react'

// What account deletion leaves to be said once the screen that caused it has
// gone: a line for the sign-in screen, after a request or after a device
// signed in from before one is signed out; and the Book's notice, after a
// sign-in has restored the account. Held in memory alone, as the accepted
// invitation's address is, so a reload forgets both; neither is put in an
// address or in storage. The sentences themselves are deletion.ts's.
//
// The sign-in line is let go when a session arrives, and the notice when the
// session ends or the member leaves the Book.

export interface NoticeState {
  signIn?: string
  restored: boolean
}

export class Notices {
  private state: NoticeState = { restored: false }
  private readonly listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  readonly getState = (): NoticeState => this.state

  private set(state: NoticeState): void {
    if (state.signIn === this.state.signIn && state.restored === this.state.restored) return
    this.state = state
    for (const listener of this.listeners) listener()
  }

  // A line for the sign-in screen, set just before the session is ended.
  leaving(line: string): void {
    this.set({ ...this.state, signIn: line })
  }

  arrived(): void {
    this.set({ ...this.state, signIn: undefined })
  }

  restored(): void {
    this.set({ ...this.state, restored: true })
  }

  // The notice has been shown, or the session it was for has ended.
  seen(): void {
    this.set({ ...this.state, restored: false })
  }
}

export const notices = new Notices()

export function useNotices(): NoticeState {
  return useSyncExternalStore(notices.subscribe, notices.getState)
}
