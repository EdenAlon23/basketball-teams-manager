// Solid mixes (not translucent colors), so the initials stay readable on any background, a selected tile included.
const TINTS = [
  'bg-[color-mix(in_oklab,var(--color-wood)_18%,var(--color-panel-2))] text-wood',
  'bg-[color-mix(in_oklab,var(--color-team-blue)_18%,var(--color-panel-2))] text-[color-mix(in_oklab,var(--color-team-blue)_65%,var(--color-ink))]',
  'bg-[color-mix(in_oklab,var(--color-team-green)_18%,var(--color-panel-2))] text-[color-mix(in_oklab,var(--color-team-green)_65%,var(--color-ink))]',
  'bg-[color-mix(in_oklab,var(--color-team-purple)_18%,var(--color-panel-2))] text-[color-mix(in_oklab,var(--color-team-purple)_65%,var(--color-ink))]',
  'bg-[color-mix(in_oklab,var(--color-team-red)_18%,var(--color-panel-2))] text-[color-mix(in_oklab,var(--color-team-red)_65%,var(--color-ink))]',
  'bg-[color-mix(in_oklab,var(--color-team-yellow)_18%,var(--color-panel-2))] text-[color-mix(in_oklab,var(--color-team-yellow)_65%,var(--color-ink))]',
] as const

/** The same player gets the same tint on every screen and device: it comes from the id alone. */
export function avatarTint(playerId: string): string {
  let hash = 0
  for (const ch of playerId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return TINTS[hash % TINTS.length] ?? TINTS[0]
}
