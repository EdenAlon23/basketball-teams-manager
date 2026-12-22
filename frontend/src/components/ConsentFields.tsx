import { useId } from 'react'
import type { AgeGroup, ConsentDraft } from '../models/privacy'

/**
 * Age group, a guardian's OK under 18, and accepting the privacy policy: what every sign-up asks (the server checks
 * the same). The policy opens in a new tab so a half-filled form is not lost.
 */
export function ConsentFields({ value, onChange }: { value: ConsentDraft; onChange: (next: ConsentDraft) => void }) {
  const id = useId()
  const setAge = (age: AgeGroup) => onChange({ ...value, age, guardian: age === 'adult' ? false : value.guardian })
  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <fieldset>
        <legend className="label">גיל</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['adult', '18 ומעלה'],
              ['minor', 'מתחת ל-18'],
            ] as const
          ).map(([age, label]) => (
            <label
              key={age}
              className={`flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border px-2 font-semibold whitespace-nowrap ${
                value.age === age ? 'border-ball bg-ball/15 text-ink' : 'border-line text-muted'
              }`}
            >
              <input type="radio" name={`${id}-age`} className="size-4 accent-ball" checked={value.age === age} onChange={() => setAge(age)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {value.age === 'minor' && (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5 size-5 shrink-0 accent-ball"
            checked={value.guardian}
            onChange={(e) => onChange({ ...value, guardian: e.target.checked })}
          />
          <span>הורה או אפוטרופוס יודע/ת על ההרשמה ומסכים/ה לה. מתחת לגיל 18 הפרופיל שלך לא יהיה ציבורי.</span>
        </label>
      )}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-ball"
          checked={value.accepted}
          onChange={(e) => onChange({ ...value, accepted: e.target.checked })}
        />
        <span>
          קראתי ואני מסכים/ה ל
          <a href="#/privacy" target="_blank" rel="noopener" className="font-semibold text-ball underline underline-offset-2">
            מדיניות הפרטיות
          </a>
          : איזה מידע נשמר, למה, ואיך מוחקים אותו.
        </span>
      </label>
    </div>
  )
}
