import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib'
import { Logo } from '../components/bits'

export default function Home() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function join(e: FormEvent) {
    e.preventDefault()
    if (code.trim().length === 4) nav(`/e/${code.trim().toUpperCase()}`)
  }

  async function host(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.rpc('create_event', { p_name: name })
    setBusy(false)
    if (error) return setError(error.message)
    nav(`/e/${data.code}/screen`)
  }

  return (
    <main className="home">
      <nav className="topbar"><Logo /></nav>

      <section className="hero">
        <p className="eyebrow">Matching for researchers, job seekers and the people hiring them</p>
        <h1>The job market is <em>cooked</em> either way.</h1>
        <p className="lede">
          So skip the cover letter. Get roasted, play a two-minute puzzle with a stranger,
          and leave with the people who would actually work with you.
        </p>

        <div className="hero-actions">
          <form className="card join" onSubmit={join}>
            <label htmlFor="code">Got a room code?</label>
            <div className="row">
              <input
                id="code"
                className="code-input"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
                placeholder="ABCD"
                autoComplete="off"
                inputMode="text"
              />
              <button className="btn" disabled={code.length !== 4}>Join</button>
            </div>
          </form>

          <form className="card host" onSubmit={host}>
            <label htmlFor="event">Running an event?</label>
            <div className="row">
              <input id="event" value={name} onChange={(e) => setName(e.target.value)} placeholder="Event name" maxLength={40} />
              <button className="btn btn-ink" disabled={busy || !name.trim()}>{busy ? 'Opening…' : 'Host'}</button>
            </div>
            {error && <p className="error">{error}</p>}
          </form>
        </div>
      </section>

      <section className="steps">
        <div>
          <span>01</span>
          <h3>Get roasted</h3>
          <p>Paste your LinkedIn About or drop your portfolio link. You get a card and a roast you will pretend not to like.</p>
        </div>
        <div>
          <span>02</span>
          <h3>Play a stranger</h3>
          <p>Each round pairs you with someone new. You each hold half the clues, so you have to actually talk.</p>
        </div>
        <div>
          <span>03</span>
          <h3>Get seen</h3>
          <p>At the reveal you get a receipt of what partners noticed, and matches only where both of you said yes.</p>
        </div>
      </section>

      <footer className="foot">Built on Supabase. Nobody leaves with zero.</footer>
    </main>
  )
}
