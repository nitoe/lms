import { Component, type ErrorInfo, type ReactNode } from 'react'

type Props = {
  children: ReactNode
  /** Dipanggil saat error — mis. loncat ke soal berikutnya */
  onError?: (error: Error) => void
  fallbackTitle?: string
}

type State = { error: Error | null }

/**
 * Tangkap error render soal agar tidak white-screen seluruh app (sering di HP).
 * ANTIREGRESI §Latihan.Mandiri.WhiteScreen
 */
export default class SoalErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[SoalErrorBoundary]', error, info.componentStack)
    this.props.onError?.(error)
  }

  reset = () => this.setState({ error: null })

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950 space-y-2">
          <p className="font-semibold">
            {this.props.fallbackTitle || 'Soal ini tidak bisa ditampilkan'}
          </p>
          <p className="text-amber-900/80 text-xs leading-relaxed">
            Coba nomor soal lain, atau muat ulang halaman. Jawaban di nomor lain tetap tersimpan di
            perangkat ini.
          </p>
          <button type="button" className="lms-btn-secondary text-sm" onClick={this.reset}>
            Coba tampilkan lagi
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
