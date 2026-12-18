/** Player level 1..10 as ten segments plus the number, so it reads at a glance on a card. */
export function SkillMeter({ skill, className = '' }: { skill: number; className?: string }) {
  const level = Math.max(1, Math.min(10, Math.round(skill)))
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} role="img" aria-label={`רמה ${level} מתוך 10`}>
      <span className="text-xs font-semibold text-muted">רמה</span>
      <span className="flex gap-0.5" aria-hidden="true">
        {Array.from({ length: 10 }, (_, i) => (
          <span key={i} className={`h-2 w-1.5 rounded-sm ${i < level ? (level >= 8 ? 'bg-ball' : 'bg-wood') : 'bg-line'}`} />
        ))}
      </span>
      <b className="text-sm tabular-nums">{level}</b>
    </span>
  )
}
