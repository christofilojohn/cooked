import { hue, initials, ROLE_LABEL, type Profile, type SeenCard } from '../lib'

export function Logo({ small }: { small?: boolean }) {
  return (
    <span className={small ? 'logo logo-small' : 'logo'}>
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <path d="M16 3c1.2 5 8 7.500 8 15.500a8 8 0 0 1-16 0c0-4 2.600-5.500 4-8 0 2.700 1.300 4 2.700 4C14.700 10.500 14.700 6.500 16 3z" />
      </svg>
      COOKED
    </span>
  )
}

export function Avatar({ person, size = 40 }: {
  person: { id: string; name: string; avatar_url?: string | null }
  size?: number
}) {
  if (person.avatar_url) {
    return (
      <img className="avatar" src={person.avatar_url} alt="" width={size} height={size}
        style={{ width: size, height: size }} referrerPolicy="no-referrer" />
    )
  }
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: size * 0.38, background: `hsl(${hue(person.id)} 85% 78%)` }}
    >
      {initials(person.name)}
    </span>
  )
}

/** The public card: what everyone in the room sees about you. */
export function ProfileCard({ profile, compact }: { profile: Profile; compact?: boolean }) {
  return (
    <article className={`card profile role-${profile.role} ${compact ? 'compact' : ''}`}>
      <header>
        <Avatar person={profile} size={compact ? 40 : 56} />
        <div>
          <h3>{profile.name}</h3>
          <span className="role-pill">{ROLE_LABEL[profile.role]}</span>
        </div>
      </header>
      {profile.headline && <p className="headline">{profile.headline}</p>}
      {profile.roast && (
        <blockquote className="roast">
          <span className="stamp">Roasted</span>
          {profile.roast}
        </blockquote>
      )}
      {!compact && profile.tags.length > 0 && (
        <ul className="tags">
          {profile.tags.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
    </article>
  )
}

/** The seen card, printed as a receipt: evidence from partners, never self-description. */
export function Receipt({ name, event, card }: { name: string; event: string; card: SeenCard | null }) {
  const kudos = Object.entries(card?.kudos ?? {}).sort((a, b) => b[1] - a[1])
  return (
    <article className="receipt">
      <div className="receipt-head">
        <strong>COOKED</strong>
        <span>INTERVIEW RECEIPT</span>
        <span>{event.toUpperCase()}</span>
      </div>
      <div className="rule" />
      <p className="receipt-name">{name}</p>
      <p className="receipt-summary">{card?.summary ?? 'Printing your receipt…'}</p>
      {kudos.length > 0 && (
        <>
          <div className="rule" />
          <p className="receipt-label">WHAT PARTNERS TAGGED</p>
          {kudos.map(([k, n]) => (
            <p className="line" key={k}><span>{k}</span><i /><span>x{n}</span></p>
          ))}
        </>
      )}
      {(card?.moments.length ?? 0) > 0 && (
        <>
          <div className="rule" />
          <p className="receipt-label">MOMENTS ON RECORD</p>
          {card!.moments.map((m, i) => <p className="moment" key={i}>{m}</p>)}
        </>
      )}
      <div className="rule" />
      <p className="line total"><span>STATUS</span><i /><span>SEEN</span></p>
      <div className="barcode" aria-hidden="true" />
      <p className="receipt-foot">The market is cooked. You are not.</p>
    </article>
  )
}
