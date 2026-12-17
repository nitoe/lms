import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import {
  LABEL_MAPEL_US,
  MAPEL_US,
  bolehAksesUsStaf,
  ruangUs,
} from '../../lib/ujianSekolahAkses'
import { aksenMapel } from '../../lib/uiAksen'
import '../../styles/us.css'

/**
 * Hub ujian tertulis / try out US: pilih mapel → tab Kuis di ruang bank US.
 * Tidak memakai menu Kuis kelas biasa (ANTIREGRESI §Us.Isolasi).
 */

export default function UsTertulis() {
  const { user, profil } = useAuth()
  const boleh = bolehAksesUsStaf(user, profil)
  const [params] = useSearchParams()
  const bentuk = params.get('bentuk') === 'tryout' ? 'tryout' : 'ujian'

  if (!boleh) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Akses terbatas</p>
        <Link to="/ujian-sekolah" className="mt-3 inline-block text-sm font-bold text-cyan-800">
          ← Ujian Sekolah
        </Link>
      </div>
    )
  }

  return (
    <div className="us-dash space-y-6">
      <div>
        <Link to="/ujian-sekolah" className="text-sm font-semibold text-cyan-800 hover:underline">
          ← Ujian Sekolah
        </Link>
        <h1 className="mt-2 text-xl font-bold text-slate-900 sm:text-2xl">
          {bentuk === 'tryout' ? 'Try Out Tertulis' : 'Ujian Tertulis'}
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">
          Pilih mapel untuk membuka ruang bank US (tab <strong>Kuis</strong>). Saat menyusun kuis, pilih
          bentuk{' '}
          <strong>{bentuk === 'tryout' ? 'Try Out Tertulis' : 'Ujian Tertulis'}</strong>. Data terpisah
          dari kuis kelas biasa (prefix mapel US).
        </p>
      </div>

      <section className="us-dash-mapel-kartu-grid" aria-label="Mapel tertulis US">
        {MAPEL_US.map((mapel) => {
          const r = ruangUs(mapel)
          const label = LABEL_MAPEL_US[mapel] ?? mapel
          const a = aksenMapel(mapel)
          return (
            <Link
              key={r.id}
              to={`/kelas/${encodeURIComponent(r.id)}?tab=kuis`}
              className="us-dash-kartu"
            >
              <div className="us-dash-kartu-head" style={{ background: a.cover }}>
                <span className="us-dash-kartu-label">{label}</span>
              </div>
              <div className="us-dash-kartu-body">
                <p className="us-dash-kartu-kode">{mapel}</p>
                <p className="us-dash-kartu-cta">
                  Buka tab Kuis
                  <span aria-hidden>→</span>
                </p>
              </div>
            </Link>
          )
        })}
      </section>
    </div>
  )
}
