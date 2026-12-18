import { useEffect, useId, useState, type FormEvent } from 'react'
import { POSITIONS, type Player, type Position } from '../models'
import { usePhotos, useData } from '../store/useData'
import { photoToDataUrl } from '../utils/image'
import { POSITION_LABEL } from '../utils/labels'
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
}

const blank: Form = { name: '', nickname: '', jerseyNumber: '', position: 'SF', skill: 5, heightCm: '' }

/** Client-side validation mirrors the backup schema limits; the store never receives an invalid player. */
function validate(f: Form): string | null {
  if (!f.name.trim()) return 'צריך שם'
  if (f.name.trim().length > 40) return 'שם ארוך מדי'
  const n = f.jerseyNumber === '' ? null : Number(f.jerseyNumber)
  if (n !== null && (!Number.isInteger(n) || n < 0 || n > 99)) return 'מספר חולצה בין 0 ל-99'
  const h = f.heightCm === '' ? null : Number(f.heightCm)
  if (h !== null && (!Number.isFinite(h) || h < 100 || h > 250)) return 'גובה בס"מ בין 100 ל-250'
  return null
}

export function PlayerEditor({ open, player, onClose }: Props) {
  const upsert = useData((s) => s.upsertPlayer)
  const setPhoto = usePhotos((s) => s.setPhoto)
  const existingPhoto = usePhotos((s) => (player ? s.photos[player.id] : undefined))
  const toast = useToast((s) => s.show)
  const formId = useId()
  const [form, setForm] = useState<Form>(blank)
  const [photo, setPhotoDraft] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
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
    const id = upsert({
      id: player?.id,
      name: form.name.trim(),
      nickname: form.nickname.trim().slice(0, 30),
      jerseyNumber: form.jerseyNumber === '' ? null : Number(form.jerseyNumber),
      position: form.position,
      skill: form.skill,
      heightCm: form.heightCm === '' ? null : Number(form.heightCm),
    })
    setPhoto(id, photo)
    toast(player ? 'השחקן עודכן' : 'שחקן נוסף למאגר')
    onClose()
  }

  return (
    <Modal
      open={open}
      title={player ? 'עריכת שחקן' : 'שחקן חדש'}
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
            <input id="pl-num" className="input" inputMode="numeric" value={form.jerseyNumber} onChange={(e) => setForm({ ...form, jerseyNumber: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
          </div>
          <div>
            <label className="label" htmlFor="pl-height">
              גובה (ס"מ)
            </label>
            <input id="pl-height" className="input" inputMode="numeric" value={form.heightCm} onChange={(e) => setForm({ ...form, heightCm: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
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

        <div>
          <label className="label" htmlFor="pl-skill">
            רמה: <span className="font-bold text-ball">{form.skill}</span>/10 <span className="text-xs">(משמש רק לחלוקה מאוזנת)</span>
          </label>
          <input id="pl-skill" type="range" min={1} max={10} value={form.skill} onChange={(e) => setForm({ ...form, skill: Number(e.target.value) })} className="w-full accent-ball" />
        </div>

        {error && (
          <p role="alert" className="font-medium text-bad">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
