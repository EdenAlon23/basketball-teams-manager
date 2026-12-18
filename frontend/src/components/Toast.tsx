import { create } from 'zustand'

interface ToastState {
  message: string | null
  key: number
  show: (message: string) => void
}

export const useToast = create<ToastState>((set) => ({
  message: null,
  key: 0,
  show: (message) => {
    set((s) => ({ message, key: s.key + 1 }))
    const key = useToast.getState().key
    window.setTimeout(() => {
      if (useToast.getState().key === key) set({ message: null })
    }, 2600)
  },
}))

export function Toaster() {
  const { message, key } = useToast()
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-8">
      {message && (
        <div key={key} className="animate-pop rounded-full border border-line bg-panel-2 px-5 py-3 font-medium shadow-2xl">
          {message}
        </div>
      )}
    </div>
  )
}
