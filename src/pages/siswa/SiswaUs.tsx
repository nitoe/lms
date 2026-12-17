import { Navigate } from 'react-router-dom'
import { useSiswa } from '../../context/SiswaContext'
import { bolehUsSiswa, LABEL_BENTUK_US, type BentukUs } from '../../lib/ujianSekolahAkses'

const BENTUK: { id: BentukUs; deskripsi: string }[] = [
  {
    id: 'tryout_tertulis',
    deskripsi: 'Latihan try out tertulis sebelum ujian sekolah. Kerjakan seperti kuis.',
  },
  {
    id: 'ujian_tertulis',
    deskripsi: 'Ujian sekolah tertulis per mata pelajaran.',
  },
  {
    id: 'ujian_praktik',
    deskripsi: 'Ujian praktik atau proyek. Unggah bukti sesuai instruksi guru.',
  },
]

/**
 * Halaman Ujian Sekolah area siswa (kelas 6A/6B).
 * Fase 0: skeleton — daftar bentuk penilaian; pengerjaan menyusul di fase berikutnya.
 */
export default function SiswaUs() {
  const { sesi } = useSiswa()

  if (!sesi) return <Navigate to="/siswa/masuk" replace />
  if (!bolehUsSiswa(sesi.kelas)) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Ujian Sekolah untuk kelas 6</p>
        <p className="mt-1 text-sm text-slate-600">
          Menu ini hanya tampil untuk siswa kelas 6A dan 6B.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Kelas {sesi.kelas}</p>
        <h1 className="mt-1 text-xl font-extrabold text-muh-900">Ujian Sekolah</h1>
        <p className="mt-1 text-sm text-slate-600">
          Try out tertulis, ujian tertulis, dan ujian praktik/proyek. Materi &amp; soal khusus ujian
          sekolah, terpisah dari materi kelas biasa.
        </p>
      </header>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Bentuk ujian">
        {BENTUK.map((b) => (
          <article
            key={b.id}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <h2 className="text-sm font-bold text-slate-800">{LABEL_BENTUK_US[b.id]}</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">{b.deskripsi}</p>
            <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-amber-700">
              Segera tersedia
            </p>
          </article>
        ))}
      </section>
    </div>
  )
}
