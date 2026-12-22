import { Component, type ErrorInfo, type ReactNode } from 'react'
import { reportError } from '../services/errorReport'

interface State {
  crashed: boolean
}

/** A page that crashes shows a way back instead of a blank screen, and the crash is reported. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { crashed: false }

  static getDerivedStateFromError(): State {
    return { crashed: true }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const withComponents = new Error(error.message)
    withComponents.stack = `${error.stack ?? ''}\n${info.componentStack ?? ''}`
    reportError('render', withComponents)
  }

  override render(): ReactNode {
    if (!this.state.crashed) return this.props.children
    return (
      <main className="mx-auto grid min-h-dvh max-w-md content-center gap-4 p-6 text-center" role="alert">
        <h1 className="text-2xl font-black">משהו השתבש</h1>
        <p className="text-muted">הדף נתקע. הנתונים שלכם שמורים. נסו לרענן, ואם זה חוזר, ספרו לנו מה עשיתם.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" className="btn btn-primary min-h-11" onClick={() => location.reload()}>
            רענון
          </button>
          <button
            type="button"
            className="btn min-h-11"
            onClick={() => {
              location.hash = '#/'
              location.reload()
            }}
          >
            לדף הבית
          </button>
        </div>
      </main>
    )
  }
}
