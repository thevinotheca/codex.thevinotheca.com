import { Link } from 'react-router'

// The switch between the member's two books, standing at the head of each:
// the wines tasted and the makers met, at one address and under one
// sign-in. The book being read is marked and is not a link to itself.

const BOOKS = [
  { codex: 'vini', to: '/', label: 'Codex Vini' },
  { codex: 'vinitorum', to: '/vinitorum', label: 'Codex Vinitorum' },
] as const

function Switch({ current }: { current: 'vini' | 'vinitorum' }) {
  return (
    <nav className="book-switch" aria-label="Your books">
      {BOOKS.map((book) =>
        book.codex === current ? (
          <span key={book.codex} className="book-switch-current" aria-current="page">{book.label}</span>
        ) : (
          <Link key={book.codex} to={book.to}>{book.label}</Link>
        ),
      )}
    </nav>
  )
}

export default Switch
