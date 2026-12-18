import { useState, type ReactNode } from 'react'
import { Modal } from './Modal'

interface ConfirmButtonProps {
  label: ReactNode
  title: string
  body: string
  confirmLabel: string
  onConfirm: () => void
  className?: string
}

/** Destructive actions ask once in an in-page dialog (window.confirm is blocked in embedded views). */
export function ConfirmButton({ label, title, body, confirmLabel, onConfirm, className = 'btn btn-danger' }: ConfirmButtonProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Modal
        open={open}
        title={title}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              ביטול
            </button>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setOpen(false)
                onConfirm()
              }}
            >
              {confirmLabel}
            </button>
          </>
        }
      >
        <p className="text-muted">{body}</p>
      </Modal>
    </>
  )
}
