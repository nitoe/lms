/**
 * Halaman khusus admin LMS: dashboard kurikulum + migrasi periode akademik.
 * Rute: /admin/kurikulum — selalu bisa dibuka dari menu sidebar «Kurikulum».
 */
import AdminDashboardPanel from '../components/AdminDashboardPanel'
import { MigrasiPeriodePanel } from '../components/MigrasiPeriodePanel'
import { useAuth } from '../context/AuthContext'
import { Navigate } from 'react-router-dom'
import '../styles/ruang.css'

export default function AdminKurikulum() {
  const { peran, profil } = useAuth()
  const boleh =
    peran === 'admin' ||
    profil?.role === 'admin' ||
    (profil?.email || '').toLowerCase() === 'arif.nitoe@gmail.com'

  if (!boleh) {
    return <Navigate to="/" replace />
  }

  return (
    <div className="rg-halaman">
      <header className="rg-kepala" style={{ marginBottom: '1rem' }}>
        <div>
          <h2 className="rg-judul">Kurikulum</h2>
          <p className="rg-sub">
            Dashboard admin LMS — ringkasan performa guru/siswa dan migrasi label semester
            (tahun ajaran) pada kuis &amp; tugas.
          </p>
        </div>
      </header>

      <div
        style={{
          marginBottom: '1.25rem',
          padding: '1rem 1.1rem',
          borderRadius: '1rem',
          border: '2px solid #c7d2fe',
          background: 'linear-gradient(180deg, #eef2ff 0%, #fff 45%)',
        }}
      >
        <AdminDashboardPanel aktif={true} />
      </div>

      <MigrasiPeriodePanel />
    </div>
  )
}
