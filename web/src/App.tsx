import { useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { ensureUser } from './lib'
import Home from './pages/Home'
import Room from './pages/Room'
import Screen from './pages/Screen'

/** Rooms need a session; the landing page does not, so it renders instantly. */
function WithUser({ children }: { children: (user: User) => ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    ensureUser().then(setUser, (e) => setError(e.message ?? String(e)))
  }, [])

  if (error) return <div className="center-note">Could not reach the server: {error}</div>
  if (!user) return <div className="center-note"><span className="spinner" /></div>
  return <>{children(user)}</>
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/e/:code" element={<WithUser>{(user) => <Room user={user} />}</WithUser>} />
        <Route path="/e/:code/screen" element={<WithUser>{(user) => <Screen user={user} />}</WithUser>} />
      </Routes>
    </BrowserRouter>
  )
}
