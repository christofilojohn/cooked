import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import type { User } from '@supabase/supabase-js'
import { hue, initials, supabase, type Award, type Profile } from '../lib'
import { useRoom } from '../useRoom'
import { Avatar, Logo } from '../components/bits'
import { HostBar } from './Room'

type Edge = { user_id: string; match_id: string }

/** The projector view: join code, the wall of roasts, live round progress and the reveal. */
export default function Screen({ user }: { user: User }) {
  const { code = '' } = useParams()
  const { event, people, missing, online } = useRoom(code, user.id, false)
  const [progress, setProgress] = useState({ done: 0, total: 0 })
  const [awards, setAwards] = useState<Award[]>([])
  const [edges, setEdges] = useState<Edge[]>([])
  const eventId = event?.id
  const status = event?.status
  const round = event?.round

  useEffect(() => {
    if (!eventId) return
    const load = async () => {
      if (status === 'reveal') {
        const [won, mutual] = await Promise.all([
          supabase.from('awards').select('title,user_id,detail').eq('event_id', eventId),
          supabase.from('matches').select('user_id,match_id').eq('event_id', eventId).eq('kind', 'mutual'),
        ])
        setAwards((won.data as Award[] | null) ?? [])
        setEdges((mutual.data as Edge[] | null) ?? [])
      } else if (status === 'playing') {
        const { data } = await supabase.from('games').select('status').eq('event_id', eventId).eq('round', round!)
        setProgress({ done: (data ?? []).filter((g) => g.status === 'done').length, total: data?.length ?? 0 })
      }
    }
    load()
    const timer = setInterval(load, 3000)
    return () => clearInterval(timer)
  }, [eventId, status, round])

  if (missing) return <div className="center-note">No room called {code.toUpperCase()}</div>
  if (!event) return <div className="center-note"><span className="spinner" /></div>

  const joinUrl = `${window.location.origin}/e/${event.code}`
  const isHost = event.host === user.id

  return (
    <main className="screen">
      <header className="screen-top">
        <Logo />
        <span className="screen-event">{event.name}</span>
        <Link className="screen-link" to={`/e/${event.code}`}>Open player view</Link>
      </header>

      {isHost && <HostBar event={event} count={people.length} />}

      {event.status === 'reveal' ? (
        <section className="screen-reveal">
          <div>
            <p className="eyebrow">The Reveal</p>
            <h1>Everybody got <em>seen</em>.</h1>
            <Constellation people={people} edges={edges} />
            <p className="muted">{edges.length / 2} mutual matches. Check your phone for yours.</p>
          </div>
          <div className="award-wall">
            {awards.map((a, i) => {
              const winner = people.find((p) => p.id === a.user_id)
              return (
                <div className="card award" key={a.title} style={{ animationDelay: `${i * 0.25}s` }}>
                  <h3>{a.title}</h3>
                  <p>{winner && <Avatar person={winner} size={28} />} {winner?.name}</p>
                  <span>{a.detail}</span>
                </div>
              )
            })}
          </div>
        </section>
      ) : (
        <section className="screen-lobby">
          <div className="join-panel">
            <p className="eyebrow">Join on your phone</p>
            <div className="qr"><QRCodeSVG value={joinUrl} size={220} bgColor="transparent" fgColor="#17130f" /></div>
            <p className="big-code">{event.code}</p>
            <p className="muted">{joinUrl.replace(/^https?:\/\//, '')}</p>
            <p className="status-line">
              {event.status === 'lobby'
                ? `${people.length} in the room · ${online.length} online`
                : `Round ${event.round} · ${progress.done}/${progress.total} games finished`}
            </p>
          </div>
          <div className="wall">
            {people.length === 0 && <p className="wall-empty">The job market is cooked either way.<br />Scan to find out how cooked you are.</p>}
            {people.map((p, i) => <WallCard key={p.id} profile={p} index={i} />)}
          </div>
        </section>
      )}
    </main>
  )
}

function WallCard({ profile, index }: { profile: Profile; index: number }) {
  return (
    <article className="card wall-card" style={{ rotate: `${((index * 37) % 5) - 2}deg` }}>
      <header><Avatar person={profile} size={36} /><strong>{profile.name}</strong></header>
      <p>{profile.roast}</p>
    </article>
  )
}

/** Mutual matches drawn as a graph: people on a ring, a line per mutual yes. */
function Constellation({ people, edges }: { people: Profile[]; edges: Edge[] }) {
  const size = 520
  const radius = size / 2 - 44
  const position = new Map(people.map((p, i) => {
    const angle = (i / Math.max(people.length, 1)) * Math.PI * 2 - Math.PI / 2
    return [p.id, { x: size / 2 + radius * Math.cos(angle), y: size / 2 + radius * Math.sin(angle) }]
  }))
  const lines = edges.filter((e) => e.user_id < e.match_id && position.has(e.user_id) && position.has(e.match_id))
  return (
    <svg className="constellation" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Graph of mutual matches">
      {lines.map((e, i) => {
        const from = position.get(e.user_id)!
        const to = position.get(e.match_id)!
        return <line key={i} x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ animationDelay: `${0.4 + i * 0.3}s` }} />
      })}
      {people.map((p) => {
        const at = position.get(p.id)!
        return (
          <g key={p.id} transform={`translate(${at.x} ${at.y})`}>
            <circle r="24" fill={`hsl(${hue(p.id)} 85% 78%)`} />
            <text textAnchor="middle" dy="5">{initials(p.name)}</text>
            <text className="node-name" textAnchor="middle" dy="42">{p.name.split(' ')[0]}</text>
          </g>
        )
      })}
    </svg>
  )
}
