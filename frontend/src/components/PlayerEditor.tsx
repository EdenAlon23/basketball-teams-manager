import { useEffect, useId, useState, type FormEvent } from 'react'
import {
  HANDS,
  MAX_BIO_LENGTH,
  MAX_STRENGTHS,
  MAX_TRAIT_LENGTH,
  MAX_TRAITS,
  POSITIONS,
  STRENGTHS,
  type Hand,
  type Player,
  type Position,
  type Strength,
} from '../models'
import { usePlayerAccess } from '../store/useAccount'
import { usePhotos, useData } from '../store/useData'
import { photoToDataUrl } from '../utils/image'
import { HAND_LABEL, POSITION_LABEL, STRENGTH_LABEL, TRAIT_PRESETS } from '../utils/labels'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { Modal } from './Modal'
import { useToast } from './Toast'

interface Props {
  open: boolean
  player: Player | null
  onClose: () => void
}

interface Form {
  name: string
  nickname: string
  jerseyNumber: string
  position: Position
  skill: number
  heightCm: string
  bio: string
  traits: string[]
  hand: Hand | null
  strengths: Strength[]
}

const blank: Form = {
  name: '',
  nickname: '',
  jerseyNumber: '',
  position: 'SF',
  skill: 5,
  heightCm: '',
  bio: '',
  traits: [],
  hand: null,
  strengths: [],
}

/** Collapses spaces and caps the length, so a trait chip never breaks the layout. */
const cleanTrait = (t: string): string => t.replace(/\s+/g, ' ').trim().slice(0, MAX_TRAIT_LENGTH)

/** Client-side validation mirrors the backup schema limits; the store never receives an invalid player. */
function validate(f: Form): string | null {
  if (!f.name.trim()) return 'צריך שם'
  if (f.name.trim().length > 40) return 'שם ארוך מדי'
  const n = f.jerseyNumber === '' ? null : Number(f.jerseyNumber)
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 99)) return 'מספר חולצה בין 0 ל-99'
  const h = f.heightCm === '' ? null : Number(f.heightCm)
  if (h !== null && (!Number.isFinite(h) || h < 100 || h > 250)) return 'גובה בס"מ בין 100 ל-250'
  if (f.bio.trim().length > MAX_BIO_LENGTH) return `משפט עד ${MAX_BIO_LENGTH} תווים`
  if (f.traits.length > MAX_TRAITS) return `עד ${MAX_TRAITS} מאפיינים`
  return null
}

export function PlayerEditor({ open, player, onClose }: Props) {
  const upsert = useData((s) => s.upsertPlayer)
  const setPhoto = usePhotos((s) => s.setPhoto)
  const existingPhoto = usePhotos((s) => (player ? s.photos[player.id] : undefined))
  const toast = useToast((s) => s.show)
  const access = usePlayerAccess(player?.id ?? '')
  // A coach may set the level of a player someone else owns, and nothing else about them.
  const skillOnly = !!player && !access.canEdit
  const formId = useId()
  const [form, setForm] = useState<Form>(blank)
  const [photo, setPhotoDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [customTrait, setCustomTrait] = useState('')

  const toggleTrait = (raw: string) => {
    const trait = cleanTrait(raw)
    if (!trait) return
    if (form.traits.includes(trait)) {
      setForm({ ...form, traits: form.traits.filter((t) => t !== trait) })
    } else if (form.traits.length >= MAX_TRAITS) {
      setError(`עד ${MAX_TRAITS} מאפיינים`)
    } else {
      setError(null)
      setForm({ ...form, traits: [...form.traits, trait] })
    }
  }

  const toggleStrength = (s: Strength) => {
    if (form.strengths.includes(s)) {
      setForm({ ...form, strengths: form.strengths.filter((x) => x !== s) })
    } else if (form.strengths.length >= MAX_STRENGTHS) {
      setError(`עד ${MAX_STRENGTHS} תכונות חזקות`)
    } else {
      setError(null)
      setForm({ ...form, strengths: [...form.strengths, s] })
    }
  }

  const addCustomTrait = () => {
    if (!cleanTrait(customTrait)) return
    toggleTrait(customTrait)
    setCustomTrait('')
  }

  useEffect(() => {
    if (!open) return
    setError(null)
    setCustomTrait('')
    setPhotoDraft(existingPhoto ?? null)
    setForm(
      player
        ? {
            name: player.name,
            nickname: player.nickname,
            jerseyNumber: player.jerseyNumber?.toString() ?? '',
            position: player.position,
            skill: player.skill,
            heightCm: player.heightCm?.toString() ?? '',
            bio: player.bio ?? '',
            traits: player.traits ?? [],
            hand: player.hand ?? null,
            strengths: player.strengths ?? [],
          }
        : blank,
    )
  }, [open, player, existingPhoto])

  const onPhoto = async (file: File | undefined) => {
    if (!file) return
    try {
      setPhotoDraft(await photoToDataUrl(file))
    } catch {
      setError('לא הצלחתי לקרוא את התמונה')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const err = validate(form)
    if (err) {
      setError(err)
      return
    }
    if (skillOnly && player) {
      upsert({ ...player, skill: form.skill })
      toast('הרמה עודכנה')
      onClose()
      return
    }
    const id = upsert({
      id: player?.id,
      name: form.name.trim(),
      nickname: form.nickname.trim().slice(0, 30),
      jerseyNumber: form.jerseyNumber === '' ? null : Number(form.jerseyNumber),
      position: form.position,
      skill: form.skill,
      heightCm: form.heightCm === '' ? null : Number(form.heightCm),
      bio: form.bio.replace(/\s+/g, ' ').trim(),
      traits: form.traits,
      hand: form.hand ?? undefined,
      strengths: form.strengths,
    })
    setPhoto(id, photo)
    toast(player ? 'השחקן עודכן' : 'שחקן נוסף למאגר')
    onClose()
  }

  const skillField = (
    <div>
      <label className="label" htmlFor="pl-skill">
        רמה: <span className="font-bold text-ball">{form.skill}</span>/10 <span className="text-xs">(משמש רק לחלוקה מאוזנת)</span>
      </label>
      <input
        id="pl-skill"
        type="range"
        min={1}
        max={10}
        value={form.skill}
        disabled={!access.canEditSkill}
        aria-describedby={access.canEditSkill ? undefined : 'pl-skill-note'}
        onChange={(e) => setForm({ ...form, skill: Number(e.target.value) })}
        className="w-full accent-ball disabled:opacity-50"
      />
      {!access.canEditSkill && (
        <p id="pl-skill-note" className="mt-1 text-xs text-muted">
          את הרמה קובע מאמן או מנהל, כדי שהחלוקה תישאר הוגנת.
        </p>
      )}
    </div>
  )

  return (
    <Modal
      open={open}
      title={skillOnly ? `רמה: ${player?.name ?? ''}` : player ? 'עריכת שחקן' : 'שחקן חדש'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            ביטול
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            שמירה
          </button>
        </>
      }
    >
      {skillOnly ? (
        <form id={formId} onSubmit={submit} className="grid gap-4" noValidate>
          <p className="text-sm text-muted">הפרטים של השחקן שייכים לבעלים שלו. מאמן קובע רק את הרמה.</p>
          {skillField}
        </form>
      ) : (
        <form id={formId} onSubmit={submit} className="grid gap-4" noValidate>
          <div className="flex items-center gap-4">
            {photo ? (
              <img src={photo} alt="" className="size-20 rounded-full border-2 border-ball object-cover" />
            ) : (
              <Avatar playerId="new" name={form.name || '?'} size="lg" />
            )}
            <div className="flex flex-wrap gap-2">
              <label className="btn cursor-pointer">
                <Icon name="camera" size={18} />
                {photo ? 'החלפת תמונה' : 'הוספת תמונה'}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => void onPhoto(e.target.files?.[0])} />
              </label>
              {photo && (
                <button type="button" className="btn btn-ghost text-muted" onClick={() => setPhotoDraft(null)}>
                  הסרה
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="pl-name">
                שם
              </label>
              <input id="pl-name" className="input" value={form.name} maxLength={40} required onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="pl-nick">
                כינוי
              </label>
              <input id="pl-nick" className="input" value={form.nickname} maxLength={30} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
            </div>
            <div>
              <label className="label" htmlFor="pl-num">
                מספר חולצה
              </label>
              <input
                id="pl-num"
                className="input"
                inputMode="numeric"
                value={form.jerseyNumber}
                onChange={(e) =>
                  setForm({
                    ...form,
                    jerseyNumber: e.target.value.replace(/\D/g, '').slice(0, 2),
                  })
                }
              />
            </div>
            <div>
              <label className="label" htmlFor="pl-height">
                גובה (ס"מ)
              </label>
              <input
                id="pl-height"
                className="input"
                inputMode="numeric"
                value={form.heightCm}
                onChange={(e) =>
                  setForm({
                    ...form,
                    heightCm: e.target.value.replace(/\D/g, '').slice(0, 3),
                  })
                }
              />
            </div>
          </div>

          <fieldset>
            <legend className="label">עמדה</legend>
            <div className="flex flex-wrap gap-2">
              {POSITIONS.map((p) => (
                <button key={p} type="button" className="chip" aria-pressed={form.position === p} onClick={() => setForm({ ...form, position: p })}>
                  <span className="font-bold">{p}</span> {POSITION_LABEL[p]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label">יד</legend>
            <div className="flex flex-wrap gap-2">
              {HANDS.map((h) => (
                <button
                  key={h}
                  type="button"
                  className="chip"
                  aria-pressed={form.hand === h}
                  onClick={() => setForm({ ...form, hand: form.hand === h ? null : h })}
                >
                  {HAND_LABEL[h]}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="label">
              תכונות חזקות{' '}
              <span className="text-xs">
                (אפשר כמה · {form.strengths.length}/{MAX_STRENGTHS})
              </span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {STRENGTHS.map((st) => (
                <button key={st} type="button" className="chip" aria-pressed={form.strengths.includes(st)} onClick={() => toggleStrength(st)}>
                  {STRENGTH_LABEL[st]}
                </button>
              ))}
            </div>
          </fieldset>

          {skillField}

          <div>
            <label className="label" htmlFor="pl-bio">
              משפט על השחקן
            </label>
            <input
              id="pl-bio"
              className="input"
              value={form.bio}
              maxLength={MAX_BIO_LENGTH}
              placeholder='למשל: "לא מפספס מהפינה"'
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
            />
          </div>

          <fieldset>
            <legend className="label">
              איך לשמור עליו{' '}
              <span className="text-xs">
                (אפשר כמה · {form.traits.length}/{MAX_TRAITS})
              </span>
            </legend>
            <div className="flex flex-wrap gap-2">
              {[...TRAIT_PRESETS, ...form.traits.filter((t) => !(TRAIT_PRESETS as readonly string[]).includes(t))].map((t) => (
                <button key={t} type="button" className="chip" aria-pressed={form.traits.includes(t)} onClick={() => toggleTrait(t)}>
                  {t}
                </button>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                className="input flex-1"
                value={customTrait}
                maxLength={MAX_TRAIT_LENGTH}
                placeholder="מאפיין משלכם"
                aria-label="מאפיין משלכם"
                onChange={(e) => setCustomTrait(e.target.value)}
                onKeyDown={(e) => {
                  // Enter adds the trait instead of submitting the whole form.
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addCustomTrait()
                  }
                }}
              />
              <button type="button" className="btn" onClick={addCustomTrait} disabled={!cleanTrait(customTrait)}>
                הוספה
              </button>
            </div>
          </fieldset>

          {error && (
            <p role="alert" className="font-medium text-bad">
              {error}
            </p>
          )}
        </form>
      )}
    </Modal>
  )
}
