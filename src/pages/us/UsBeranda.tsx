import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import {
  EMAIL_AKSES_KHUSUS_US,
  LABEL_BENTUK_US,
  LABEL_MAPEL_US,
  MAPEL_US,
  bolehAksesUsStaf,
  ruangUs,
  type BentukUs,
} from '../../lib/ujianSekolahAkses'
import { aksenMapel, inisialMapel } from '../../lib/uiAksen'
import '../../styles/us.css'

const BENTUK_RINGKAS: { id: BentukUs; deskripsi: string }[] = [
  {
    id: 'tryout_tertulis',
    deskripsi: 'Satu kali try out tertulis tahun ini. Mekanisme sama dengan kuis TKA.',
  },
  {
    id: 'ujian_tertulis',
    deskripsi: 'Ujian sekolah tertulis per mapel. Bank soal & materi terpisah dari ruang kelas biasa.',
  },
  {
    id: 'ujian_praktik',
    deskripsi: 'Ujian praktik / proyek. Mekanisme pengumpulan & penilaian mengikuti template tugas.',
  },
]

/** Inisial singkat untuk kartu (label tanpa prefix US). */
function inisialUs(mapelUs: string): string {
  const dasar = LABEL_MAPEL_US[mapelUs] ?? mapelUs.replace(/^US\s+/, '')
  return inisialMapel(dasar)
}

export default function UsBeranda() {
  const { user, profil } = useAuth()
  const akunUji = (user?.email || '').toLowerCase() === EMAIL_AKSES_KHUSUS_US
  const boleh = bolehAksesUsStaf(user, profil)

  if (!boleh) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Akses Ujian Sekolah terbatas</p>
        <p className="mt-1 text-sm text-slate-600">
          Menu ini hanya untuk wali kelas 6A/6B atau akun uji sistem.
        </p>
      </div>
    )
  }

  return (
    <div className="us-dash space-y-6">
      <section className="us-dash-hero">
        <div className="us-dash-hero-inner">
          <p className="us-dash-eyebrow">Kelas 6 · Bank bersama 6A &amp; 6B</p>
          <h1 className="us-dash-judul">Ujian Sekolah</h1>
          <p className="us-dash-lead">
            Kelola materi, bank soal, try out tertulis, ujian tertulis, dan ujian praktik/proyek.
            Materi &amp; bank soal terpisah dari ruang kelas biasa. Siswa mengerjakan dari menu{' '}
            <strong>Ujian Sekolah</strong> di dashboard mereka.
            {akunUji ? ' Akun ini memiliki akses uji sistem.' : null}
          </p>
        </div>
      </section>

      <section className="us-dash-bentuk" aria-label="Bentuk penilaian">
        <h2 className="us-dash-section-judul">Tiga bentuk penilaian</h2>
        <div className="us-dash-bentuk-grid">
          {BENTUK_RINGKAS.map((b) => (
            <article key={b.id} className="us-dash-bentuk-kartu">
              <h3 className="us-dash-bentuk-nama">{LABEL_BENTUK_US[b.id]}</h3>
              <p className="us-dash-bentuk-desc">{b.deskripsi}</p>
              <p className="us-dash-bentuk-status">
                {b.id === 'ujian_praktik'
                  ? 'Siap — buat lewat menu Tugas (mapel US …)'
                  : b.id === 'tryout_tertulis'
                    ? 'Siap — susun kuis di tab Kuis ruang mapel (bentuk Try Out)'
                    : 'Siap — susun kuis di tab Kuis ruang mapel (bentuk Ujian Tertulis)'}
              </p>
            </article>
          ))}
        </div>
      </section>


      <section aria-label="Praktik cepat">
        <div className="us-dash-bentuk-kartu" style={{ borderStyle: 'dashed' }}>
          <h3 className="us-dash-bentuk-nama">Ujian praktik / proyek</h3>
          <p className="us-dash-bentuk-desc">
            Buat tugas dengan mapel berprefix US (tersedia di form Tugas baru untuk kelas 6A/6B).
            Siswa mengumpulkan dari menu Ujian Sekolah → tab Praktik/Proyek.
          </p>
          <p className="mt-3">
            <Link to="/tugas/baru" className="text-sm font-bold text-cyan-800 hover:underline">
              Buka form tugas baru →
            </Link>
          </p>
        </div>
      </section>

      <div>
        <p className="us-dash-section-judul">Mata pelajaran Ujian Sekolah</p>
        <p className="us-dash-mapel-lead">
          Klik kartu untuk membuka ruang bank (materi, bank soal, kuis). Prefix <code>US</code> di
          data memastikan terpisah dari mapel reguler dan TKA.
        </p>
        <section className="us-dash-mapel-kartu-grid" aria-label="Mata pelajaran Ujian Sekolah">
          {MAPEL_US.map((mapel) => {
            const r = ruangUs(mapel)
            const label = LABEL_MAPEL_US[mapel] ?? mapel
            const a = aksenMapel(mapel)
            return (
              <Link
                key={r.id}
                to={`/kelas/${encodeURIComponent(r.id)}?tab=materi`}
                className="us-dash-kartu"
              >
                <div className="us-dash-kartu-head" style={{ background: a.cover }}>
                  <span className="us-dash-inisial" style={{ color: a.coverFg }}>
                    {inisialUs(mapel)}
                  </span>
                  <span className="us-dash-kartu-label">{label}</span>
                </div>
                <div className="us-dash-kartu-body">
                  <p className="us-dash-kartu-kode">{mapel}</p>
                  <p className="us-dash-kartu-cta">
                    Materi · Bank soal · Kuis
                    <span aria-hidden>→</span>
                  </p>
                </div>
              </Link>
            )
          })}
        </section>
      </div>
    </div>
  )
}
