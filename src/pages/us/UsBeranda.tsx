import { useAuth } from '../../context/AuthContext'
import {
  EMAIL_AKSES_KHUSUS_US,
  LABEL_BENTUK_US,
  LABEL_MAPEL_US,
  MAPEL_US,
  bolehAksesUsStaf,
  type BentukUs,
} from '../../lib/ujianSekolahAkses'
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
              <p className="us-dash-bentuk-status">Segera — fondasi akses &amp; menu sudah aktif</p>
            </article>
          ))}
        </div>
      </section>

      <section className="us-dash-mapel" aria-label="Mata pelajaran">
        <h2 className="us-dash-section-judul">Mata pelajaran Ujian Sekolah</h2>
        <p className="us-dash-mapel-lead">
          Semua mapel dari Penilaian yang berlaku kelas 6. Bank &amp; materi memakai prefix{' '}
          <code>US</code> agar terpisah dari ruang kelas reguler dan TKA.
        </p>
        <ul className="us-dash-mapel-list">
          {MAPEL_US.map((m) => (
            <li key={m} className="us-dash-mapel-item">
              <span className="us-dash-mapel-label">{LABEL_MAPEL_US[m] ?? m}</span>
              <span className="us-dash-mapel-kode">{m}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
