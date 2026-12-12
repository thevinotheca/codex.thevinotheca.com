import { Navigate, Route, Routes, useParams } from 'react-router'
import Account from './account/Account.tsx'
import Atlas from './atlas/Atlas.tsx'
import Book from './book/Book.tsx'
import { EditEntry, NewEntry } from './form/EntryForm.tsx'
import Shell from './session/Shell.tsx'

// The Book is the landing place and the hub. Every screen carries a back
// control to its parent in its header, save the Atlas, which is full screen
// and floats its back control over the map.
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

function App() {
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Book />} />
        <Route path="/account" element={<Account />} />
        <Route path="/atlas" element={<Atlas />} />
        <Route path="/entries/new" element={<NewEntry />} />
        <Route path="/entries/:id" element={<EntryAddress />} />
        <Route path="/entries/:id/edit" element={<EditEntry />} />
      </Routes>
    </Shell>
  )
}

export default App
