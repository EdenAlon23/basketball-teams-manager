import { useState, type InputHTMLAttributes } from 'react'
import { Icon } from './Icon'

export function Field({ label, id, hint, ...input }: { label: string; id: string; hint?: string | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <input id={id} className="input" required aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  )
}

/** Password input with a show/hide toggle, so people can check what they typed on a phone keyboard. */
export function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
}: {
  id: string
  label: string
  value: string
  onChange: (v: string) => void
  autoComplete: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          // The input is LTR inside an RTL form: its inline start is the left, where the toggle sits.
          className="input ps-12"
          type={visible ? 'text' : 'password'}
          dir="ltr"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={128}
          required
        />
        <button
          type="button"
          className="absolute inset-y-0 end-0 grid w-12 place-items-center text-muted hover:text-ink"
          aria-label={visible ? 'הסתרת הסיסמה' : 'הצגת הסיסמה'}
          aria-pressed={visible}
          onClick={() => setVisible((v) => !v)}
        >
          <Icon name={visible ? 'eyeOff' : 'eye'} size={20} />
        </button>
      </div>
    </div>
  )
}

/** An error under a form, read out by screen readers when it appears. */
export function FormError({ children }: { children: string | null }) {
  if (!children) return null
  return (
    <p className="rounded-xl border border-bad/40 bg-bad/10 px-3 py-2 text-sm font-semibold text-bad" role="alert">
      {children}
    </p>
  )
}
