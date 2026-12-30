import { useEffect, useId, useRef, type ReactNode } from 'react'

interface ModalProps {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  /** The question must be answered: no ×, and Esc or a tap outside does not close it. */
  required?: boolean
}

/** Native <dialog>: focus trap, Esc to close and inert background come from the browser, not custom code. */
export function Modal({ open, title, onClose, children, footer, required = false }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  // Several dialogs sit on one page, so a fixed id would name them all after the first one.
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        if (required) e.preventDefault()
      }}
      onClose={() => {
        // A second Esc closes a dialog in Chrome even when the first one was refused.
        if (required && open) ref.current?.showModal()
        else onClose()
      }}
      onClick={(e) => {
        if (!required && e.target === ref.current) onClose()
      }}
      className="m-auto w-[min(100vw-1.5rem,34rem)] rounded-brand border border-line bg-panel p-0 text-ink backdrop:bg-black/70 backdrop:backdrop-blur-sm open:animate-pop"
      aria-labelledby={titleId}
    >
      <div className="flex max-h-[85dvh] flex-col">
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 id={titleId} className="text-lg font-bold">
            {title}
          </h2>
          {!required && (
            <button type="button" className="btn btn-ghost size-11 p-0 text-xl" onClick={onClose} aria-label="סגירה">
              ×
            </button>
          )}
        </header>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
      </div>
    </dialog>
  )
}
