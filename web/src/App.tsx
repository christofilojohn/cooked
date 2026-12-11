import { useEffect, useState } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { ensureUser } from './lib'
import Home from './pages/Home'
import Room from './pages/Room'
import Screen from './pages/Screen'

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    ensureUser().then(setUser, (e) => setError(e.message ?? String(e)))
  }, [])

  if (error) return <div className="center-note">Could not reach Supabase: {error}</div>
  if (!user) return <div className="center-note"><span className="spinner" /></div>

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/e/:code" element={<Room user={user} />} />
        <Route path="/e/:code/screen" element={<Screen user={user} />} />
      </Routes>
    </BrowserRouter>
  )
}
