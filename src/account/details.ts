import type { Member } from '../backend/profile.ts'

// The member's details on Account: name and place, shown as text beside the
// address, or opened in place as two fields with Save and Cancel. What the
// block draws and what each action does to it are decided here, without
// React; the Save itself, the shared busy flag and the drawing stay with the
// screen.
//
// The fields are seeded when Edit is pressed and at no other time, so a
// server answer arriving while they are open does not replace what the member
// is typing. A successful Save returns the block to text, and the text is the
// acknowledgement. A failed one keeps the fields as typed and says so; the
// message stands until the next Save is sent, or the fields are closed.

export type Details =
  | { editing: false }
  | { editing: true; name: string; place: string; error?: string }

export type DetailsAction =
  | { type: 'edit'; member?: Member }
  | { type: 'change'; field: 'name' | 'place'; value: string }
  | { type: 'cancel' }
  | { type: 'saving' }
  | { type: 'failed' }
  | { type: 'saved' }

export const SHOWING: Details = { editing: false }

// PLACEHOLDER WORDING. The member-facing text of this message is not yet
// written; it is to be written together with the import question and the two
// messages Position 189 holds. What stands here is plain and provisional.
export const NOT_SAVED = 'Not saved. Nothing was changed; try again.'

// PLACEHOLDER WORDING, as NOT_SAVED: the row's reading where a value is unset.
export const NOT_SET = 'Not set'

export function details(state: Details, action: DetailsAction): Details {
  switch (action.type) {
    case 'edit':
      return { editing: true, name: action.member?.name ?? '', place: action.member?.place ?? '' }
    case 'change':
      return state.editing ? { ...state, [action.field]: action.value } : state
    case 'cancel':
      return SHOWING
    case 'saving':
      return state.editing ? { ...state, error: undefined } : state
    case 'failed':
      return state.editing ? { ...state, error: NOT_SAVED } : state
    case 'saved':
      return SHOWING
  }
}

// A shown value: the value, or NOT_SET where there is none. Null, absent and
// the empty string are alike nothing, as the byline treats them.
export function shown(value: string | null | undefined): string {
  return value || NOT_SET
}
