import { mapLinks } from '../utils/maps'

/** "Navigate there" buttons for a session's place. Renders nothing when no place was given. */
export function MapLinks({ location, className = '' }: { location: string | null | undefined; className?: string }) {
  const links = mapLinks(location ?? '')
  if (!links) return null
  return (
    <div className={`flex flex-wrap gap-2 ${className}`}>
      {links.waze && (
        <a className="btn" href={links.waze} target="_blank" rel="noopener noreferrer">
          ניווט ב-Waze
        </a>
      )}
      <a className="btn" href={links.google} target="_blank" rel="noopener noreferrer">
        {links.waze ? 'Google Maps' : 'פתיחה במפה'}
      </a>
    </div>
  )
}
