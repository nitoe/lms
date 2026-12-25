import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { AuthProvider } from './context/AuthContext'
import { PeriodeProvider } from './context/PeriodeContext'
import { SiswaProvider } from './context/SiswaContext'
import App from './App'
import './index.css'
import './styles/siswa.css'
import './styles/materi-halaman.css'
import './styles/materi-media.css'
import './styles/materi.css'

// Setelah deploy, chunk hash berubah. Event Vite bila preload gagal → muat ulang sekali.
window.addEventListener('vite:preloadError', ((event: Event) => {
  try {
    ;(event as Event & { preventDefault?: () => void }).preventDefault?.()
  } catch {
    /* ignore */
  }
  const key = 'lms_chunk_reload_v1'
  try {
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, '1')
      window.location.reload()
    }
  } catch {
    /* ignore */
  }
}) as EventListener)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <PeriodeProvider>
          <SiswaProvider>
            <App />
          </SiswaProvider>
        </PeriodeProvider>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
