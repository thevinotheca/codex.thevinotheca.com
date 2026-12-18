import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router'
import Account from './account/Account.tsx'
import Book from './book/Book.tsx'
import { EditEntry, NewEntry } from './form/EntryForm.tsx'
import MakerBook from './makers/MakerBook.tsx'
import { EditMaker, NewMaker } from './makers/MakerForm.tsx'
import Shell from './session/Shell.tsx'

// The member has two books at this one address: the wines, at /, and the
// winemakers, at /vinitorum, each with its own form. A switch at the head of
// each leads to the other.
//
// The Book is the landing place and the hub. Every screen carries a back
// control to its parent in its header. The atlas is a section of the Book's
// page and has no screen of its own.
//
// The Book's own parent is the Library, which is a different deployment, so
// its control and the sign-in screen's are plain anchors rather than router
// links: there is no route here to carry them to (Position 81).
//
// Every route stands behind the shell's gate. Sign-in is a code typed into
// the gate's own screen, so it returns to no route of its own: the gate lets
// the session through to whichever route was asked for. The invitation
// screen is the gate's too, drawn at /invitation when there is no session;
// with a session that address goes to the Book. Neither is a route here.

// The retired Entry screen's address, kept by bookmarks and history, opens
// the wine's panel on the Book in its place. It draws nothing of its own and
// replaces itself, so the dead address does not stay behind.
function EntryAddress() {
  const { id = '' } = useParams()
  return <Navigate to={`/?wine=${id}`} replace />
}

// The retired Atlas screen's address, with or without a wine, opens the
// Book at its atlas in the same way.
function AtlasAddress() {
  const [search] = useSearchParams()
  return <Navigate to={`/?atlas=${search.get('wine') ?? ''}`} replace />
}

function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Book />} />
        <Route path="/account" element={<Account />} />
        <Route path="/atlas" element={<AtlasAddress />} />
        <Route path="/entries/new" element={<NewEntry />} />
        <Route path="/entries/:id" element={<EntryAddress />} />
        <Route path="/entries/:id/edit" element={<EditEntry />} />
        <Route path="/vinitorum" element={<MakerBook />} />
        <Route path="/vinitorum/new" element={<NewMaker />} />
        <Route path="/vinitorum/:id/edit" element={<EditMaker />} />
      </Routes>
    </Shell>
  )
}

export default App
