import React from 'react'
import { button } from '../ui'

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || 'An unexpected error occurred.' }
  }

  componentDidCatch(error, info) {
    console.error('Portal UI error boundary caught:', error, info)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-slate-900">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-card">
            <p className="text-xs font-semibold uppercase tracking-widest text-rose-600">Application recovery</p>
            <h1 className="mt-2 text-2xl font-semibold">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-600">
              The portal encountered an unexpected rendering issue. Your session data has not been lost.
            </p>
            {this.state.message && (
              <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-600" role="alert">
                {this.state.message}
              </p>
            )}
            <button
              type="button"
              className={`${button} mt-5 w-full`}
              onClick={() => window.location.reload()}
            >
              Reload portal
            </button>
          </div>
        </main>
      )
    }
    return this.props.children
  }
}
