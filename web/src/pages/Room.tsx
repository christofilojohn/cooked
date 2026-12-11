import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import type { User } from '@supabase/supabase-js'
import { call, linkedinEnabled, ROLE_LABEL, supabase, type Award, type EventRow, type Game, type Match, type Profile, type SeenCard } from '../lib'

// The web lookup needs a Parallel API key on the server; hidden until one is configured.
const WEB_LOOKUP = import.meta.env.VITE_WEB_LOOKUP === 'true'
import { useRoom } from '../useRoom'
import { Avatar, Logo, ProfileCard, Receipt } from '../components/bits'
import GameView from '../components/GameView'

export default function Room({ user }: { user: User }) {
  const { code = '' } = useParams()
  const room = useRoom(code, user.id)
  const { event, me, people, game } = room
  const [hostPlays, setHostPlays] = useState(false)
  const joined = people.some((p) => p.id === user.id)
  const demo = Boolean(event?.is_demo && event.host === user.id)
  const demoId = demo && event?.status !== 'reveal' ? event?.id : undefined
  const [params] = useSearchParams()
  const [autopilot, setAutopilot] = useState(params.get('auto') === '1')
  const auto = demo && autopilot

  // In a demo room the visitor always plays, and their browser drives the bots.
  useEffect(() => {
    if (demo) setHostPlays(true)
  }, [demo])
  useEffect(() => {
    if (!demoId) return
    const tick = () => { call('demo', { action: 'tick', event_id: demoId, autopilot: auto }).catch(() => {}) }
    tick()
    const timer = setInterval(tick, 2000)
    return () => clearInterval(timer)
  }, [demoId, auto])

  // Anyone with a card who opens the link joins the room.
  useEffect(() => {
    if (event && me && !joined && (event.host !== user.id || hostPlays)) {
      supabase.rpc('join_event', { p_code: event.code }).then(room.refresh)
    }
  }, [event, me, joined, hostPlays, user.id, room.refresh])

  if (room.missing) {
    return (
      <main className="room">
        <div className="card center">
          <h2>No room called {code.toUpperCase()}</h2>
          <p className="muted">Check the code on the big screen.</p>
          <Link className="btn" to="/">Back</Link>
        </div>
      </main>
    )
  }
  if (!event || me === undefined) return <div className="center-note"><span className="spinner" /></div>

  const isHost = event.host === user.id
  const partner = game ? people.find((p) => p.id === (game.a === user.id ? game.b : game.a)) ?? null : null
  const spectating = isHost && !joined && !hostPlays && !demo

  let body
  if (spectating) {
    body = (
      <div className="card center">
        <h2>You are hosting</h2>
        <p className="muted">Run the room from here, or make a card and play along.</p>
        <button className="btn" onClick={() => setHostPlays(true)}>Play too</button>
      </div>
    )
  } else if (!me) {
    body = <Onboarding onDone={room.refresh} demo={demo} auto={auto} />
  } else if (event.status === 'reveal') {
    body = <Reveal event={event} me={me} people={people} />
  } else if (game) {
    body = <GameView key={game.id} game={game} me={me} partner={partner} voted={room.voted} onChange={room.refresh} auto={auto} />
  } else {
    body = (
      <>
        <div className="card center">
          <p className="eyebrow">{event.name}</p>
          <h2>{event.round === 0 ? 'You are in' : 'You are in the next round'}</h2>
          <p className="muted">
            {people.length} {people.length === 1 ? 'person' : 'people'} in the room, {room.online.length} online.
            Games start when the host says so.
          </p>
        </div>
        <ProfileCard profile={me} />
        <People people={people.filter((p) => p.id !== me.id)} online={room.online} />
      </>
    )
  }

  return (
    <main className="room">
      <nav className="topbar">
        <Link to="/"><Logo small /></Link>
        <span className="code-pill">{event.code}</span>
      </nav>
      {demo
        ? <DemoGuide event={event} hasCard={Boolean(me)} count={people.length} game={game} voted={room.voted}
            auto={auto} onTakeOver={() => setAutopilot(false)} />
        : isHost && <HostBar event={event} count={people.length} />}
      {body}
    </main>
  )
}

function People({ people, online }: { people: Profile[]; online: string[] }) {
  if (people.length === 0) return null
  return (
    <section className="people">
      <p className="label">Also cooked</p>
      {people.map((p) => (
        <div className="person" key={p.id}>
          <Avatar person={p} />
          <div>
            <strong>{p.name}</strong>
            <span>{p.headline ?? ROLE_LABEL[p.role]}</span>
          </div>
          {online.includes(p.id) && <i className="dot" title="online" />}
        </div>
      ))}
    </section>
  )
}

/** Host controls: start rounds and trigger the reveal. Shared with the big screen. */
export function HostBar({ event, count }: { event: EventRow; count: number }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function run(fn: string, label: string) {
    setBusy(label)
    setError('')
    try {
      await call(fn, { event_id: event.id })
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy('')
  }

  if (event.status === 'reveal') return null
  return (
    <div className="hostbar">
      <span>Host · {count} in · round {event.round}</span>
      <div className="row">
        <button className="btn btn-small" disabled={!!busy || count < 2} onClick={() => run('start-round', 'Generating games…')}>
          {busy === 'Generating games…' ? busy : `Start round ${event.round + 1}`}
        </button>
        <button
          className="btn btn-small btn-ink"
          disabled={!!busy || event.round === 0}
          onClick={() => window.confirm('End the event and reveal matches?') && run('reveal', 'Revealing…')}
        >
          {busy === 'Revealing…' ? busy : 'The Reveal'}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  )
}

const DEMO_STEPS = ['Card', 'Lobby', 'Play', 'Vote', 'Reveal']

/** Walks a solo visitor through the whole loop, one action at a time. */
function DemoGuide({ event, hasCard, count, game, voted, auto, onTakeOver }: {
  event: EventRow; hasCard: boolean; count: number; game: Game | null; voted: boolean
  auto: boolean; onTakeOver: () => void
}) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function run(fn: string) {
    setBusy(fn)
    setError('')
    try {
      await call(fn, { event_id: event.id })
    } catch (e) {
      setError((e as Error).message)
    }
    setBusy('')
  }

  let step = 0
  let text = 'Make your card. Use the sample profile if you are in a hurry.'
  let action = null
  let next = '' // what autopilot does from this state
  if (event.status === 'reveal') {
    step = 4
    text = 'That is the whole loop: card, game, private vote, reveal. Scroll down for your receipt and matches.'
    action = <Link className="btn btn-small btn-ink" to={`/e/${event.code}/screen`}>See the big-screen view</Link>
  } else if (game && game.status !== 'done') {
    step = 2
    text = 'Your partner is a bot holding the other half of the clues. Read the chat, then answer together.'
  } else if (game && game.b && !voted) {
    step = 3
    text = 'Vote in private. Your partner only ever finds out if you both say yes.'
  } else if (game) {
    step = 4
    next = 'reveal'
    text = 'Round done. End the event to see what the room made of you.'
    action = (
      <>
        <button className="btn btn-small" disabled={!!busy} onClick={() => run('reveal')}>
          {busy === 'reveal' ? 'Revealing…' : 'The Reveal'}
        </button>
        <button className="btn btn-small btn-ink" disabled={!!busy} onClick={() => run('start-round')}>
          {busy === 'start-round' ? 'Pairing…' : 'Play another round'}
        </button>
      </>
    )
  } else if (hasCard) {
    step = 1
    const ready = count >= 4
    if (count >= 6) next = 'start-round'
    text = ready
      ? 'The room is filling up with bot players. At a real event these are people scanning the QR code.'
      : 'Bot players are joining the room…'
    action = (
      <button className="btn btn-small" disabled={!!busy || !ready} onClick={() => run('start-round')}>
        {busy ? 'Pairing everyone…' : 'Start round 1'}
      </button>
    )
  }

  // Autopilot presses the host buttons after a pause long enough to read the screen.
  useEffect(() => {
    if (!auto || !next || busy || error) return
    const timer = setTimeout(() => run(next), 3500)
    return () => clearTimeout(timer)
  }, [auto, next, busy, error])

  return (
    <div className="demo-guide">
      {auto && event.status !== 'reveal' && (
        <div className="autopilot">
          <span><i />Autopilot is playing this for you</span>
          <button onClick={onTakeOver}>Take over</button>
        </div>
      )}
      <div className="demo-steps">
        <strong>Demo</strong>
        {DEMO_STEPS.map((label, i) => (
          <span key={label} className={i === step ? 'now' : i < step ? 'done' : ''}>{label}</span>
        ))}
      </div>
      <p>{text}</p>
      {action && <div className="row">{action}</div>}
      {error && <p className="error">{error}</p>}
    </div>
  )
}

const SAMPLE_FORM = {
  name: 'Sam Rivera',
  role: 'seeker',
  about: 'Machine learning engineer, four years in robotics and computer vision. I like Postgres more than is healthy. Recently laid off in a reorg, now looking for a research-heavy team.',
  looking_for: 'A small team doing applied ML research',
  contact: 'sam@example.com',
}

function Onboarding({ onDone, demo, auto }: { onDone: () => void; demo?: boolean; auto?: boolean }) {
  const [form, setForm] = useState({
    name: '', role: 'seeker', about: '', portfolio_url: '', looking_for: '', contact: '', web_lookup: false,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }))

  // LinkedIn sign-in is optional: it links to the current session and brings name and photo.
  const [linkedin, setLinkedin] = useState(false)
  const [photo, setPhoto] = useState('')
  useEffect(() => {
    linkedinEnabled().then(setLinkedin)
    supabase.auth.getUser().then(({ data }) => {
      const meta = data.user?.user_metadata ?? {}
      const fullName = meta.name ?? meta.full_name
      if (meta.picture ?? meta.avatar_url) setPhoto(meta.picture ?? meta.avatar_url)
      if (fullName) setForm((f) => (f.name ? f : { ...f, name: String(fullName).slice(0, 60) }))
    })
  }, [])

  async function connectLinkedin() {
    setError('')
    const options = { redirectTo: window.location.href, scopes: 'openid profile email' }
    const linked = await supabase.auth.linkIdentity({ provider: 'linkedin_oidc', options })
    if (!linked.error) return
    // Linking fails if this LinkedIn account already has a Cooked user: sign in as that user.
    const signedIn = await supabase.auth.signInWithOAuth({ provider: 'linkedin_oidc', options })
    if (signedIn.error) setError(signedIn.error.message)
  }

  // Autopilot fills in the sample profile, shows it for a moment, then submits.
  useEffect(() => {
    if (!auto) return
    set(SAMPLE_FORM)
    const timer = setTimeout(() => send({ ...form, ...SAMPLE_FORM }), 3000)
    return () => clearTimeout(timer)
  }, [auto])

  function submit(e: FormEvent) {
    e.preventDefault()
    send(form)
  }

  async function send(data: typeof form) {
    setBusy(true)
    setError('')
    try {
      await call('ingest', data)
      onDone()
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  if (busy) {
    return (
      <div className="card center">
        <span className="spinner" />
        <h2>Reading your life's work</h2>
        <p className="muted">Then summarising it in one unkind sentence.</p>
      </div>
    )
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>Make your card</h2>
      <p className="muted">Thirty seconds. The roast is free.</p>
      {demo && (
        <button type="button" className="btn btn-ink wide" onClick={() => set(SAMPLE_FORM)}>
          Fill in a sample profile
        </button>
      )}
      {photo ? (
        <p className="linked"><img src={photo} alt="" referrerPolicy="no-referrer" />Connected to LinkedIn. Your photo goes on your card.</p>
      ) : linkedin && (
        <button type="button" className="btn-linkedin" onClick={connectLinkedin}>
          <span aria-hidden="true">in</span>Continue with LinkedIn
        </button>
      )}

      <label>Name
        <input required value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoComplete="name" />
      </label>

      <div className="label">I am here as</div>
      <div className="segmented">
        {(Object.keys(ROLE_LABEL) as Profile['role'][]).map((r) => (
          <button type="button" key={r} className={form.role === r ? 'on' : ''} onClick={() => set({ role: r })}>
            {ROLE_LABEL[r]}
          </button>
        ))}
      </div>

      <label>About you
        <textarea
          rows={4}
          value={form.about}
          onChange={(e) => set({ about: e.target.value })}
          placeholder="Paste your LinkedIn About, a CV snippet, or just say what you do."
        />
      </label>
      <label>Portfolio or personal site <span className="opt">optional</span>
        <input type="url" value={form.portfolio_url} onChange={(e) => set({ portfolio_url: e.target.value })} placeholder="https://" />
      </label>
      <label>Looking for <span className="opt">optional</span>
        <input value={form.looking_for} onChange={(e) => set({ looking_for: e.target.value })} placeholder="A cofounder, a postdoc, a job, a hire…" maxLength={300} />
      </label>
      <label>How matches reach you <span className="opt">only shown to your matches</span>
        <input value={form.contact} onChange={(e) => set({ contact: e.target.value })} placeholder="Email or a link" maxLength={200} />
      </label>
      {WEB_LOOKUP && (
        <label className="check">
          <input type="checkbox" checked={form.web_lookup} onChange={(e) => set({ web_lookup: e.target.checked })} />
          Also search the web for my public work
        </label>
      )}

      {error && <p className="error">{error}</p>}
      <button className="btn wide">Roast me</button>
    </form>
  )
}

function Reveal({ event, me, people }: { event: EventRow; me: Profile; people: Profile[] }) {
  const [card, setCard] = useState<SeenCard | null>(null)
  const [matches, setMatches] = useState<Match[]>([])
  const [awards, setAwards] = useState<Award[]>([])

  useEffect(() => {
    const load = async () => {
      const [seen, mine, won] = await Promise.all([
        supabase.from('seen_cards').select('*').eq('event_id', event.id).eq('user_id', me.id).maybeSingle(),
        supabase.rpc('my_matches', { p_event: event.id }),
        supabase.from('awards').select('title,user_id,detail').eq('event_id', event.id),
      ])
      setCard(seen.data as SeenCard | null)
      setMatches((mine.data as Match[] | null) ?? [])
      setAwards((won.data as Award[] | null) ?? [])
    }
    load()
    // The summary line lands a few seconds after the reveal; pick it up over Realtime.
    const channel = supabase.channel(`seen:${event.id}:${me.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'seen_cards', filter: `event_id=eq.${event.id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [event.id, me.id])

  const mine = awards.filter((a) => a.user_id === me.id)

  return (
    <section className="reveal">
      <div className="reveal-title">
        <p className="eyebrow">{event.name} · The Reveal</p>
        <h1>You were <em>seen</em>.</h1>
      </div>

      <Receipt name={me.name} event={event.name} card={card} />

      {mine.map((a) => (
        <div className="card award mine" key={a.title}>
          <span>You won</span>
          <h3>{a.title}</h3>
          <p>{a.detail}</p>
        </div>
      ))}

      <h2 className="section">Your matches</h2>
      {matches.length === 0 && <p className="muted">Matching…</p>}
      {matches.map((m) => (
        <article className="card match" key={m.match_id}>
          <header>
            <Avatar person={{ id: m.match_id, name: m.name }} size={48} />
            <div>
              <h3>{m.name}</h3>
              <span>{m.headline}</span>
            </div>
            <span className={`kind ${m.kind}`}>{m.kind === 'mutual' ? 'Mutual yes' : 'Wildcard'}</span>
          </header>
          <p className="reason">{m.reason}</p>
          {m.contact ? <Contact value={m.contact} name={m.name} /> : <p className="muted">Find them in the room. They are expecting you.</p>}
        </article>
      ))}

      {awards.length > 0 && (
        <>
          <h2 className="section">Room awards</h2>
          {awards.map((a) => {
            const winner = people.find((p) => p.id === a.user_id)
            return (
              <div className="award-row" key={a.title}>
                {winner && <Avatar person={winner} size={36} />}
                <div>
                  <strong>{a.title}</strong>
                  <span>{winner?.name} · {a.detail}</span>
                </div>
              </div>
            )
          })}
        </>
      )}
    </section>
  )
}

function Contact({ value, name }: { value: string; name: string }) {
  const first = name.split(' ')[0]
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    return <a className="btn wide" href={`mailto:${value}?subject=${encodeURIComponent('We matched on Cooked')}`}>Book 20 minutes with {first}</a>
  }
  if (/^https:\/\//.test(value)) {
    return <a className="btn wide" href={value} target="_blank" rel="noreferrer">Book 20 minutes with {first}</a>
  }
  return <p className="contact">Reach {first}: {value}</p>
}
