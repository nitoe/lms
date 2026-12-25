import { Navigate, Route, Routes } from 'react-router-dom'
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react'
import { useAuth } from './context/AuthContext'
import { useSiswa } from './context/SiswaContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import { isStaf } from './lib/peran'
import { bolehAksesTkaStaf, bolehImportRekapTka } from './lib/tkaAkses'
import { bolehAksesUsStaf } from './lib/ujianSekolahAkses'
import { adalahPemilikAi } from './lib/pengaturanAi'


/** Bila berkas lama hilang setelah deploy, muat ulang sekali. */
const malas: typeof lazy = (muat) =>
  lazy(() =>
    muat().then(
      (m) => (sessionStorage.removeItem('muat-ulang'), m),
      (e) => {
        if (sessionStorage.getItem('muat-ulang')) throw e
        sessionStorage.setItem('muat-ulang', '1')
        location.reload()
        return new Promise<never>(() => {})
      },
    ),
  )

const OrangtuaMasuk = malas(() => import('./pages/OrangtuaMasuk'))
const Beranda = malas(() => import('./pages/Beranda'))
const AdminKurikulum = malas(() => import('./pages/AdminKurikulum'))
const KelasList = malas(() => import('./pages/KelasList'))
const KelasDetail = malas(() => import('./pages/KelasDetail'))
const TugasDashboard = malas(() => import('./pages/TugasDashboard'))
const TugasDetail = malas(() => import('./pages/TugasDetail'))
const RekapNilai = malas(() => import('./pages/RekapNilai'))
const SiswaMasuk = malas(() => import('./pages/siswa/SiswaMasuk'))
const SiswaLayout = malas(() => import('./pages/siswa/SiswaLayout'))
const SiswaBeranda = malas(() => import('./pages/siswa/SiswaBeranda'))
const SiswaMateri = malas(() => import('./pages/siswa/SiswaMateri'))
const SiswaPencapaian = malas(() => import('./pages/siswa/SiswaPencapaian'))
const SiswaTugas = malas(() => import('./pages/siswa/SiswaTugas'))
const SiswaKuis = malas(() => import('./pages/siswa/SiswaKuis'))
const SiswaTka = malas(() => import('./pages/siswa/SiswaTka'))
const SiswaUs = malas(() => import('./pages/siswa/SiswaUs'))
const TkaBeranda = malas(() => import('./pages/tka/TkaBeranda'))
const TkaRekap = malas(() => import('./pages/tka/TkaRekap'))
const TkaImportRekap = malas(() => import('./pages/tka/TkaImportRekap'))
const TkaPerkembangan = malas(() => import('./pages/tka/TkaPerkembangan'))
const UsBeranda = malas(() => import('./pages/us/UsBeranda'))
const UsPraktik = malas(() => import('./pages/us/UsPraktik'))
const UsTertulis = malas(() => import('./pages/us/UsTertulis'))
const LombaList = malas(() => import('./pages/lomba/LombaList'))
const LombaDetail = malas(() => import('./pages/lomba/LombaDetail'))
const LombaForm = malas(() => import('./pages/lomba/LombaForm'))
const SiswaLomba = malas(() => import('./pages/siswa/SiswaLomba'))
const SiswaLombaDetail = malas(() => import('./pages/siswa/SiswaLombaDetail'))
const OrangtuaBeranda = malas(() => import('./pages/OrangtuaBeranda'))
const Pengaturan = malas(() => import('./pages/Pengaturan'))

// Dimuat malas: editor teks kaya (TipTap) cukup besar dan hanya dipakai guru (ANTIREGRESI §13).
// Setelah deploy, hash chunk berubah. Browser yang masih memegang referensi chunk lama mendapat
// index.html (MIME text/html) dari rewrite SPA → "Failed to fetch dynamically imported module".
// Muat ulang sekali agar index.html + asset baru terambil (ANTIREGRESI §Deploy.Chunk).
function lazyWithChunkReload(factory: () => Promise<{ default: ComponentType }>) {
  return lazy(() =>
    factory().catch((err: unknown) => {
      const key = 'lms_chunk_reload_v1'
      try {
        if (!sessionStorage.getItem(key)) {
          sessionStorage.setItem(key, '1')
          window.location.reload()
          return new Promise(() => {})
        }
      } catch {
        /* private mode */
      }
      throw err
    }),
  )
}

const SoalEditor = lazyWithChunkReload(() => import('./pages/SoalEditor'))

function WajibStaf({ children }: { children: ReactNode }) {
  const { user, profil, peran, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!user || !profil || !isStaf(peran)) return <Navigate to="/masuk" replace />
  return children
}

/** Menu TKA: hanya admin TKA (pembuat aplikasi) dan wali kelas 6. Penegak sebenarnya: firestore.rules. */
function WajibTkaStaf({ children }: { children: ReactNode }) {
  const { user, profil, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!bolehAksesTkaStaf(user, profil)) return <Navigate to="/" replace />
  return children
}

/** Menu Ujian Sekolah: email khusus + wali 6A/6B. Penegak sebenarnya: firestore.rules. */
function WajibUsStaf({ children }: { children: ReactNode }) {
  const { user, profil, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!bolehAksesUsStaf(user, profil)) return <Navigate to="/" replace />
  return children
}

/** Import rekap TKA: admin LMS atau admin TKA (email khusus). */
function WajibImportRekapTka({ children }: { children: ReactNode }) {
  const { user, profil, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!bolehImportRekapTka(user, profil)) return <Navigate to="/tka" replace />
  return children
}


/** Pengaturan AI: hanya akun pemilik AI (UID + email). Akun lain dialihkan ke Beranda. */
function WajibPemilikAi({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!adalahPemilikAi(user)) return <Navigate to="/" replace />
  return children
}

function WajibOrangtua({ children }: { children: ReactNode }) {
  const { user, profil, peran, loading } = useAuth()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!user || !profil || (peran !== 'orangtua' && peran !== 'admin')) {
    return <Navigate to="/orangtua/masuk" replace />
  }
  return children
}

function WajibSiswa({ children }: { children: ReactNode }) {
  const { sesi, loading } = useSiswa()
  if (loading) return <div className="p-8 text-sm text-muted">Memuat…</div>
  if (!sesi) return <Navigate to="/siswa/masuk" replace />
  return children
}

export default function App() {
  return (
    <Suspense fallback={<div className="lms-empty">Memuat…</div>}>
      <Routes>
      <Route path="/masuk" element={<Login />} />
      <Route path="/siswa/masuk" element={<SiswaMasuk />} />
      <Route path="/orangtua/masuk" element={<OrangtuaMasuk />} />

      <Route
        path="/siswa"
        element={
          <WajibSiswa>
            <SiswaLayout />
          </WajibSiswa>
        }
      >
        <Route index element={<SiswaBeranda />} />
        <Route path="materi" element={<SiswaMateri />} />
        <Route path="tugas" element={<SiswaTugas />} />
        <Route path="kuis" element={<SiswaKuis />} />
        <Route path="tka" element={<SiswaTka />} />
        <Route path="ujian-sekolah" element={<SiswaUs />} />
        <Route path="lomba" element={<SiswaLomba />} />
        <Route path="lomba/:lombaId" element={<SiswaLombaDetail />} />
        <Route path="pencapaian" element={<SiswaPencapaian />} />
        {/* Alias lama */}
        <Route path="kelas" element={<Navigate to="/siswa/materi" replace />} />
      </Route>

      <Route
        path="/orangtua"
        element={
          <WajibOrangtua>
            <OrangtuaBeranda />
          </WajibOrangtua>
        }
      />

      <Route
        element={
          <WajibStaf>
            <Layout />
          </WajibStaf>
        }
      >
        <Route index element={<Beranda />} />
        <Route path="kelas" element={<KelasList />} />
        <Route path="kelas/:ruangId" element={<KelasDetail />} />
        <Route path="tugas" element={<TugasDashboard />} />
        <Route path="tugas/:tugasId" element={<TugasDetail />} />
        {/* Alias lama: /tugas-kuis → /tugas */}
        <Route path="tugas-kuis" element={<Navigate to="/tugas" replace />} />
        <Route path="rekap-nilai" element={<RekapNilai />} />
        <Route path="admin/kurikulum" element={<AdminKurikulum />} />
        <Route
          path="pengaturan"
          element={
            <WajibPemilikAi>
              <Pengaturan />
            </WajibPemilikAi>
          }
        />
        <Route
          path="tka"
          element={
            <WajibTkaStaf>
              <TkaBeranda />
            </WajibTkaStaf>
          }
        />
        <Route
          path="tka/rekap"
          element={
            <WajibTkaStaf>
              <TkaRekap />
            </WajibTkaStaf>
          }
        />
        <Route
          path="tka/perkembangan"
          element={
            <WajibTkaStaf>
              <TkaPerkembangan />
            </WajibTkaStaf>
          }
        />
        <Route
          path="tka/import-rekap"
          element={
            <WajibTkaStaf>
              <WajibImportRekapTka>
                <TkaImportRekap />
              </WajibImportRekapTka>
            </WajibTkaStaf>
          }
        />
        <Route
          path="ujian-sekolah"
          element={
            <WajibUsStaf>
              <UsBeranda />
            </WajibUsStaf>
          }
        />
        <Route
          path="ujian-sekolah/tertulis"
          element={
            <WajibUsStaf>
              <UsTertulis />
            </WajibUsStaf>
          }
        />
        <Route
          path="ujian-sekolah/praktik"
          element={
            <WajibUsStaf>
              <UsPraktik />
            </WajibUsStaf>
          }
        />
        <Route
          path="kelas/:ruangId/soal/:paketId"
          element={
            <Suspense fallback={<div className="lms-empty">Memuat editor soal…</div>}>
              <SoalEditor />
            </Suspense>
          }
        />
        <Route path="lomba" element={<LombaList />} />
        <Route path="lomba/baru" element={<LombaForm />} />
        <Route path="lomba/:lombaId" element={<LombaDetail />} />
        <Route path="lomba/:lombaId/edit" element={<LombaForm />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
      </Suspense>
  )
}
