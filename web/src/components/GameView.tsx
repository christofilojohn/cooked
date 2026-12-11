import { useEffect, useRef, useState, type FormEvent } from 'react'
import { KUDOS, supabase, type Game, type Profile } from '../lib'
import { Avatar, ProfileCard } from './bits'

type Message = { id: number; sender: string; body: string }
type Props = { game: Game; me: Profile; partner: Profile | null; voted: boolean; onChange: () => void; auto?: boolean }

export default function GameView(props: Props) {
  const { game } = props
  if (game.status === 'pending' || !game.spec) {
    return (
      <section className="card center">
        <span className="spinner" />
        <h2>Cooking up your game</h2>
        <p className="muted">Building a puzzle out of what you two have in common.</p>
      </section>
    )
  }
  return game.status === 'live' ? <Live {...props} /> : <Done {...props} />
}

function Live({ game, me, partner, onChange, auto }: Props) {
  const spec = game.spec!
  const side = game.a === me.id ? 'a' : 'b'
  const other = side === 'a' ? 'b' : 'a'
  const clues = side === 'a' ? spec.clues_a : spec.clues_b
  const [picks, setPicks] = useState<Record<number, number>>({})
  const [messages, setMessages] = useState<Message[]>([])
  const [draft, setDraft] = useState('')
  const [now, setNow] = useState(Date.now())
  const finished = useRef(false)
  const log = useRef<HTMLDivElement>(null)

  // Chat: load history, then stream inserts over Realtime (RLS limits it to the two players).
  useEffect(() => {
    supabase.from('messages').select('id,sender,body').eq('game_id', game.id).order('id')
      .then(({ data }) => setMessages(data ?? []))
    const channel = supabase.channel(`game:${game.id}`)
      .on('postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'messages', filter: `game_id=eq.${game.id}` },
        (payload) => setMessages((list) =>
          list.some((m) => m.id === payload.new.id) ? list : [...list, payload.new as Message]))
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [game.id])

  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight })
  }, [messages.length])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [])

  const left = Math.max(0, Math.ceil((new Date(game.ends_at!).getTime() - now) / 1000))
  useEffect(() => {
    if (left > 0 || finished.current) return
    finished.current = true
    supabase.rpc('finish_game', { p_game: game.id }).then(onChange)
  }, [left, game.id, onChange])

  async function pick(q: number, choice: number) {
    setPicks((p) => ({ ...p, [q]: choice }))
    await supabase.rpc('lock_answer', { p_game: game.id, p_q: q, p_choice: choice })
    onChange()
  }

  // Autopilot: share my clues once, then follow the partner's answers one at a time.
  const spoke = useRef(false)
  useEffect(() => {
    if (!auto || !partner || spoke.current) return
    const timer = setTimeout(() => {
      spoke.current = true
      supabase.from('messages').insert({ game_id: game.id, sender: me.id, body: `Here is my half. ${clues.join(' ')}`.slice(0, 500) }).then()
    }, 5000)
    return () => clearTimeout(timer)
  }, [auto])
  useEffect(() => {
    if (!auto) return
    const q = spec.questions.findIndex((_, i) => {
      const theirs = game.answers[i]?.[other]
      const mine = picks[i] ?? game.answers[i]?.[side]
      return partner ? theirs !== undefined && theirs !== mine : mine === undefined
    })
    if (q < 0) return
    const timer = setTimeout(() => pick(q, partner ? game.answers[q][other]! : 0), 1400)
    return () => clearTimeout(timer)
  }, [auto, game.answers, picks])

  async function send(e: FormEvent) {
    e.preventDefault()
    const body = draft.trim()
    if (!body) return
    setDraft('')
    await supabase.from('messages').insert({ game_id: game.id, sender: me.id, body })
  }

  return (
    <section className="game">
      <header className="game-head">
        <div>
          <p className="eyebrow">Round {game.round}{partner ? ` · with ${partner.name}` : ' · solo against the house'}</p>
          <h2>{spec.title}</h2>
        </div>
        <span className={`timer ${left <= 20 ? 'hot' : ''}`}>
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
        </span>
      </header>
      <p className="premise">{spec.premise}</p>

      <div className="card clues">
        <p className="label">Only you can see these</p>
        <ul>{clues.map((c) => <li key={c}>{c}</li>)}</ul>
        {partner
          ? <p className="hint">{partner.name} holds the other half. Neither of you can answer alone.</p>
          : <p className="hint">Odd one out this round, so the house plays your partner badly. Best guess wins.</p>}
      </div>

      {partner && (
        <div className="card chat">
          <div className="chat-log" ref={log}>
            {messages.length === 0 && <p className="muted">Say what your clues are. That is the whole trick.</p>}
            {messages.map((m) => (
              <p key={m.id} className={m.sender === me.id ? 'bubble mine' : 'bubble'}>{m.body}</p>
            ))}
          </div>
          <form onSubmit={send} className="row">
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Share a clue…" maxLength={500} />
            <button className="btn btn-ink" disabled={!draft.trim()}>Send</button>
          </form>
        </div>
      )}

      {spec.questions.map((question, q) => {
        const mine = picks[q] ?? game.answers[q]?.[side]
        const theirs = game.answers[q]?.[other]
        const agreed = partner ? mine !== undefined && mine === theirs : mine !== undefined
        return (
          <div className={`card question ${agreed ? 'agreed' : ''}`} key={q}>
            <p className="q">
              <span>{q + 1}</span>{question.q}
              {agreed && <em>Locked</em>}
            </p>
            <div className="options">
              {question.options.map((option, i) => (
                <button key={i} className={mine === i ? 'option picked' : 'option'} onClick={() => pick(q, i)}>
                  {option}
                  <span className="who">
                    {mine === i && <Avatar person={me} size={22} />}
                    {partner && theirs === i && <Avatar person={partner} size={22} />}
                  </span>
                </button>
              ))}
            </div>
            {partner && mine !== undefined && theirs !== undefined && !agreed && (
              <p className="hint">You disagree. Talk it out; you both need the same answer.</p>
            )}
          </div>
        )
      })}
    </section>
  )
}

function Done({ game, partner, voted, onChange, auto }: Props) {
  const spec = game.spec!
  const [would, setWould] = useState<boolean | null>(null)
  const [kudos, setKudos] = useState('')
  const [busy, setBusy] = useState(false)
  const total = spec.questions.length
  const verdict = ['Fully cooked.', 'Lightly cooked.', 'Medium rare.', 'Not cooked at all.'][game.score ?? 0] ?? ''

  // Autopilot: show the choice being made, then lock it in.
  useEffect(() => {
    if (!auto || !partner || voted) return
    const show = setTimeout(() => { setWould(true); setKudos('great explainer') }, 2200)
    const cast = setTimeout(async () => {
      await supabase.rpc('cast_vote', { p_game: game.id, p_would_work: true, p_kudos: 'great explainer' })
      onChange()
    }, 4500)
    return () => { clearTimeout(show); clearTimeout(cast) }
  }, [auto, voted])

  async function vote() {
    if (would === null || !kudos) return
    setBusy(true)
    await supabase.rpc('cast_vote', { p_game: game.id, p_would_work: would, p_kudos: kudos })
    setBusy(false)
    onChange()
  }

  return (
    <section className="game">
      <div className="card score">
        <p className="eyebrow">{spec.title}</p>
        <p className="big">{game.score ?? 0}<small>/{total}</small></p>
        <p>{verdict}</p>
        <ul className="answers">
          {spec.questions.map((question, q) => (
            <li key={q}>
              <span>{question.q}</span>
              <strong>{game.solution ? question.options[game.solution[q]] : '…'}</strong>
            </li>
          ))}
        </ul>
      </div>

      {partner && !voted && (
        <div className="card vote">
          <h2>Would you work with {partner.name}?</h2>
          <p className="muted">Private. They only ever find out if you both say yes.</p>
          <div className="row two">
            <button className={would === true ? 'choice on' : 'choice'} onClick={() => setWould(true)}>Yes, I would</button>
            <button className={would === false ? 'choice on' : 'choice'} onClick={() => setWould(false)}>Skip</button>
          </div>
          <p className="label">Leave them one tag. Everyone gets one.</p>
          <div className="chips">
            {KUDOS.map((k) => (
              <button key={k} className={kudos === k ? 'chip on' : 'chip'} onClick={() => setKudos(k)}>{k}</button>
            ))}
          </div>
          <button className="btn wide" disabled={busy || would === null || !kudos} onClick={vote}>Lock it in</button>
        </div>
      )}

      {(voted || !partner) && (
        <div className="card center">
          <h2>Locked in</h2>
          <p className="muted">Next round starts when the host says so. Go get a drink.</p>
        </div>
      )}
      {partner && <ProfileCard profile={partner} compact />}
    </section>
  )
}
