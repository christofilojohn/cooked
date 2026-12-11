import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { call, ensureUser, supabase, type Profile, type SeenCard } from '../lib'
import { Avatar, Logo, ProfileCard, Receipt } from '../components/bits'

const REPO = 'https://github.com/christofilojohn/cooked'
const AUTO_SECONDS = 12

const SAMPLE: Profile = {
  id: 'sample-ada',
  name: 'Ada Park',
  role: 'researcher',
  headline: 'Teaches robots to fall over more gracefully',
  roast: 'Three years into a five-year plan that Reviewer 2 has concerns about.',
  tags: ['rl', 'robotics', 'python'],
}
const PARTNER = { id: 'sample-linus', name: 'Linus Okafor' }
const SAMPLE_CARD: SeenCard = {
  user_id: SAMPLE.id,
  summary: 'The room saw you as someone who asks the question that unlocks everything.',
  kudos: { 'asked the right question': 3, 'calm under chaos': 2, 'made it fun': 1 },
  moments: [],
}

const STEPS = [
  ['Get roasted', 'Paste your LinkedIn About or a portfolio link. You get a card, tags and one affectionate roast.'],
  ['Play a stranger', 'Each round pairs you with someone new for a two-minute puzzle built from what you have in common.'],
  ['Vote in private', 'Would you work with them? Leave one kudos tag. A skip is never shown to anyone.'],
  ['The Reveal', 'Everyone gets a receipt of what partners noticed, and matches only where both said yes.'],
]
const WHY = [
  ['Evidence, not self-promotion', 'Your receipt is written from what partners tagged and what you actually did in the game chat. The loudest person in the room gets no head start.'],
  ['Nobody leaves with zero', 'The matcher guarantees every participant at least one match and one kudos, so the quiet person in the corner leaves with something.'],
  ['Safe to say no', 'Votes are private. Matches appear only on a mutual yes, and contact details are released only to your matches.'],
]
const AUDIENCE = [
  ['Researchers', 'Find collaborators who think the way you do, not just people with the same keywords.'],
  ['Job seekers', 'Show how you work in two minutes instead of describing it in a cover letter.'],
  ['People hiring', 'Meet candidates who already said yes to you, with a transcript of how they solve problems.'],
]
const STACK = [
  ['Auth', 'Anonymous sign-in, so joining is one QR scan.'],
  ['Postgres + pgvector', 'Profile embeddings; pairing and matching are SQL functions.'],
  ['Row-level security', 'Private votes, hidden puzzle answers, contact details only for matches.'],
  ['Realtime', 'Presence in the lobby; live game state, chat and the reveal.'],
  ['Edge Functions', 'Roasts, puzzle generation and the reveal run server-side.'],
  ['Built-in AI', 'Embeddings from the edge runtime, no extra service.'],
]

export default function Home() {
  const nav = useNavigate()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  // Left alone, the page rolls into a self-playing demo once per browser session.
  // Scrolling restarts the countdown; touching a form or "Stay here" cancels it.
  const [countdown, setCountdown] = useState<number | null>(
    () => (sessionStorage.getItem('cooked-autodemo') ? null : AUTO_SECONDS),
  )
  useEffect(() => {
    if (countdown === null) return
    const restart = () => setCountdown((c) => (c === null ? null : AUTO_SECONDS))
    window.addEventListener('scroll', restart, { passive: true })
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') setCountdown((c) => (c === null ? null : c - 1))
    }, 1000)
    return () => { window.removeEventListener('scroll', restart); clearInterval(timer) }
  }, [countdown === null])
  useEffect(() => {
    if (countdown !== null && countdown <= 0) {
      setCountdown(null)
      demo(true)
    }
  }, [countdown])

  async function demo(auto = false) {
    setBusy(true)
    setError('')
    setCountdown(null)
    sessionStorage.setItem('cooked-autodemo', '1')
    try {
      await ensureUser()
      const { code } = await call<{ code: string }>('demo', { action: 'create' })
      nav(`/e/${code}${auto ? '?auto=1' : ''}`)
    } catch (err) {
      setError((err as Error).message ?? 'Could not start the demo')
      setBusy(false)
    }
  }

  function join(e: FormEvent) {
    e.preventDefault()
    if (code.trim().length === 4) nav(`/e/${code.trim().toUpperCase()}`)
  }

  async function host(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await ensureUser()
      const { data, error } = await supabase.rpc('create_event', { p_name: name })
      if (error) throw error
      nav(`/e/${data.code}/screen`)
    } catch (err) {
      setError((err as Error).message ?? 'Could not create the event')
      setBusy(false)
    }
  }

  return (
    <main className="home">
      <nav className="topbar">
        <Logo />
        <span className="nav-links">
          <span className="built">Built on Supabase</span>
          <a href={REPO} target="_blank" rel="noreferrer">GitHub</a>
        </span>
      </nav>

      <section className="hero">
        <div>
          <p className="eyebrow">A matching game for hackathons, conferences and career fairs</p>
          <h1>The job market is <em>cooked</em> either way.</h1>
          <p className="lede">
            Cooked replaces the awkward networking hour. Get roasted, play two-minute puzzles
            with strangers, and leave matched with the people who would actually work with you.
          </p>

          <button className="demo-cta" onClick={() => demo()} disabled={busy} id="demo">
            <span className="play" aria-hidden="true" />
            <span>
              <strong>{busy ? 'Setting up your room…' : 'Try the live demo'}</strong>
              <small>The whole thing in two minutes. You plus five bots, no sign-up.</small>
            </span>
          </button>
          {countdown !== null && (
            <p className="autostart">
              <span className="bar"><i style={{ width: `${(1 - countdown / AUTO_SECONDS) * 100}%` }} /></span>
              The demo starts and plays itself in {Math.max(countdown, 0)}s
              <button type="button" onClick={() => setCountdown(null)}>Stay here</button>
            </p>
          )}
          {error && <p className="error">{error}</p>}

          <div className="hero-actions" id="start" onFocus={() => setCountdown(null)}>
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
                />
                <button className="btn" disabled={code.length !== 4}>Join</button>
              </div>
            </form>
            <form className="card host" onSubmit={host}>
              <label htmlFor="event">Running an event?</label>
              <div className="row">
                <input id="event" value={name} onChange={(e) => setName(e.target.value)} placeholder="Event name" maxLength={40} />
                <button className="btn btn-ink" disabled={busy || !name.trim()}>Host</button>
              </div>
            </form>
          </div>
        </div>

        <div className="showcase" aria-hidden="true">
          <ProfileCard profile={SAMPLE} compact />
          <Receipt name={SAMPLE.name} event="Hack Night" card={SAMPLE_CARD} />
          <div className="card mini-match">
            <Avatar person={PARTNER} size={34} />
            <div><strong>{PARTNER.name}</strong><span>Mutual yes</span></div>
          </div>
        </div>
      </section>

      <section className="facts">
        <div><strong>2 min</strong><span>per game, so a whole room meets in half an hour</span></div>
        <div><strong>0</strong><span>people leave without a match</span></div>
        <div><strong>100%</strong><span>of votes stay private unless the yes is mutual</span></div>
      </section>

      <section>
        <h2 className="section-title">How a round of Cooked works</h2>
        <div className="steps">
          {STEPS.map(([title, text], i) => (
            <div key={title}>
              <span>0{i + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="split">
        <div>
          <p className="eyebrow">The game</p>
          <h2 className="section-title">You each hold half the clues.</h2>
          <p className="lede">
            Every puzzle is generated for the pair, from what the two of you have in common.
            Neither player can answer alone, so you have to explain, listen and agree under a timer.
            That is most of what an interview is trying to find out.
          </p>
        </div>
        <div className="mock" aria-hidden="true">
          <div className="mock-head"><strong>The Job Posting</strong><span className="timer">1:42</span></div>
          <div className="card clues">
            <p className="label">Only you can see these</p>
            <ul>
              <li>The posting requires 8 years of experience with one framework.</li>
              <li>The salary band tops out at $95k.</li>
            </ul>
          </div>
          <p className="bubble">Mine says the framework is 5 years old. So they want 3 impossible years?</p>
          <p className="bubble mine">Ha. Yes. Locking in 3.</p>
          <div className="card question agreed">
            <p className="q"><span>1</span>By how many years does the requirement exceed the framework's age?<em>Locked</em></p>
            <div className="options">
              <span className="option">5</span>
              <span className="option picked">3<span className="who"><Avatar person={SAMPLE} size={22} /><Avatar person={PARTNER} size={22} /></span></span>
            </div>
          </div>
        </div>
      </section>

      <section>
        <h2 className="section-title">Why it is not another networking app</h2>
        <div className="grid3">
          {WHY.map(([title, text]) => (
            <div className="card" key={title}><h3>{title}</h3><p>{text}</p></div>
          ))}
        </div>
      </section>

      <section className="audience">
        {AUDIENCE.map(([title, text]) => (
          <div key={title}><h3>{title}</h3><p>{text}</p></div>
        ))}
      </section>

      <section className="stack">
        <p className="eyebrow">Under the hood</p>
        <h2 className="section-title">All of it runs on Supabase.</h2>
        <div className="grid3">
          {STACK.map(([title, text]) => (
            <div key={title}><h3>{title}</h3><p>{text}</p></div>
          ))}
        </div>
      </section>

      <section className="closing">
        <h2>The market is cooked. <em>You are not.</em></h2>
        <button className="btn btn-big" onClick={() => demo()} disabled={busy}>Try the live demo</button>
      </section>

      <footer className="foot">
        <span>Cooked · MIT licensed</span>
        <a href={REPO} target="_blank" rel="noreferrer">github.com/christofilojohn/cooked</a>
      </footer>
    </main>
  )
}
