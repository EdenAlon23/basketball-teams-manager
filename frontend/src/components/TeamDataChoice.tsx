import { useState } from 'react'
import { resolveChoice, useAccount } from '../store/useAccount'
import { Modal } from './Modal'

/** Asked once, when signing in to a team that already has data on a device that has its own data too. */
export function TeamDataChoice() {
  const pending = useAccount((s) => s.pendingChoice)
  const teamName = useAccount((s) => s.teams.find((t) => t.id === s.pendingChoice?.teamId)?.name ?? 'הקבוצה')
  const [busy, setBusy] = useState(false)
  const choose = async (choice: 'merge' | 'replace') => {
    setBusy(true)
    try {
      await resolveChoice(choice)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open={pending !== null}
      title={`ל${teamName} כבר יש נתונים`}
      onClose={() => void choose('replace')}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => void choose('replace')}>
            להציג רק את נתוני הקבוצה
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void choose('merge')}>
            לאחד ולהעלות לקבוצה
          </button>
        </>
      }
    >
      <p>גם במכשיר הזה שמורים שחקנים או מפגשים. אפשר לאחד אותם עם מה שכבר שמור בקבוצה, או להציג רק את נתוני הקבוצה.</p>
      <p className="mt-2 text-sm text-muted">
        {pending ? `בקבוצה: ${pending.data.players.length} שחקנים, ${pending.data.nights.length} מפגשים.` : ''} איחוד לא מוחק כלום.
      </p>
    </Modal>
  )
}
