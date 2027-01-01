import { useState } from 'react'
import { resolveChoice, useAccount } from '../store/useAccount'
import { useData } from '../store/useData'
import { Modal } from './Modal'

/**
 * Asked once, when a device that has data of its own opens a team it did not create. Nothing is uploaded before the
 * answer: everyone in the team would see it. One answer removes this device's data, so closing is not an answer.
 */
export function TeamDataChoice() {
  const pending = useAccount((s) => s.pendingChoice)
  const teamName = useAccount((s) => s.teams.find((t) => t.id === s.pendingChoice?.teamId)?.name ?? 'הקבוצה')
  const players = useData((s) => s.players.length)
  const nights = useData((s) => s.nights.length)
  const [busy, setBusy] = useState(false)
  const choose = async (choice: 'merge' | 'replace') => {
    setBusy(true)
    try {
      await resolveChoice(choice)
    } finally {
      setBusy(false)
    }
  }
  const teamData = pending?.data ?? null
  return (
    <Modal
      open={pending !== null}
      required
      title={teamData ? `ל${teamName} כבר יש נתונים` : `להעלות את הנתונים שלך ל${teamName}?`}
      onClose={() => undefined}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => void choose('replace')}>
            {teamData ? 'להציג רק את נתוני הקבוצה' : 'לא להעלות, למחוק מהמכשיר'}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void choose('merge')}>
            {teamData ? 'לאחד ולהעלות לקבוצה' : 'להעלות לקבוצה'}
          </button>
        </>
      }
    >
      <p>
        במכשיר הזה שמורים {players} שחקנים ו-{nights} מפגשים שלא שייכים לקבוצה.
        {teamData ? ` בקבוצה שמורים ${teamData.players.length} שחקנים ו-${teamData.nights.length} מפגשים.` : ''}
      </p>
      <p className="mt-2">אם תעלו אותם, כל חברי הקבוצה יראו את השחקנים, התמונות והמשחקים. אם לא, הם יימחקו מהמכשיר הזה.</p>
    </Modal>
  )
}
