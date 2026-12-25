import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { loginWithEmail } from '../lib/auth'
import { isFirebaseConfigured } from '../lib/firebase'
import {
  daftarPeriodeKerja,
  simpanPeriodeId,
  bacaPeriodeIdTersimpan,
  STORAGE_PERIODE_ID,
} from '../lib/periodeKerja'
import type { PeriodeAkademik } from '../types/periodeAkademik'
import { labelPeriode, labelSemester } from '../types/periodeAkademik'

/**
 * Login staf. Pilih tahun ajaran + semester dulu (pola SDM01Penilaian),
 * simpan ke localStorage sd m01.periodeId agar selaras aplikasi Penilaian.
 */
export default function Login() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [sandi, setSandi] = useState('')
  const [tampilSandi, setTampilSandi] = useState(false)
  const [galat, setGalat] = useState('')
  const [proses, setProses] = useState(false)

  const [periodeList, setPeriodeList] = useState<PeriodeAkademik[]>([])
  const [periodeLoading, setPeriodeLoading] = useState(true)
  const [tahunPilih, setTahunPilih] = useState('')
  const [semesterPilih, setSemesterPilih] = useState<'1' | '2' | ''>('')

  useEffect(() => {
    let batal = false
    setPeriodeLoading(true)
    void daftarPeriodeKerja()
      .then((list) => {
        if (batal) return
        setPeriodeList(list)
        const saved = bacaPeriodeIdTersimpan()
        const fromSaved = list.find((p) => p.id === saved)
        const def = fromSaved ?? list.find((p) => p.isDefault) ?? list[0]
        if (def) {
          setTahunPilih(def.tahunAjaran)
          setSemesterPilih(def.semester)
        }
      })
      .catch((err) => {
        console.error(err)
        if (!batal) setPeriodeList([])
      })
      .finally(() => {
        if (!batal) setPeriodeLoading(false)
      })
    return () => {
      batal = true
    }
  }, [])

  const daftarTahun = useMemo(() => {
    const set = new Set(periodeList.map((p) => p.tahunAjaran))
    return Array.from(set).sort((a, b) => b.localeCompare(a))
  }, [periodeList])

  const daftarSemester = useMemo(() => {
    if (!tahunPilih) return [] as Array<'1' | '2'>
    const set = new Set(
      periodeList.filter((p) => p.tahunAjaran === tahunPilih).map((p) => p.semester),
    )
    return (Array.from(set) as Array<'1' | '2'>).sort()
  }, [periodeList, tahunPilih])

  const periodeTerpilih = useMemo(() => {
    if (!tahunPilih || !semesterPilih) return null
    return (
      periodeList.find((p) => p.tahunAjaran === tahunPilih && p.semester === semesterPilih) ??
      null
    )
  }, [periodeList, tahunPilih, semesterPilih])

  useEffect(() => {
    if (semesterPilih && !daftarSemester.includes(semesterPilih)) {
      setSemesterPilih(daftarSemester[0] ?? '')
    }
  }, [tahunPilih, daftarSemester, semesterPilih])

  async function kirim(e: FormEvent) {
    e.preventDefault()
    setGalat('')
    if (!isFirebaseConfigured) {
      setGalat('Firebase belum dikonfigurasi.')
      return
    }
    if (periodeList.length > 0 && !periodeTerpilih) {
      setGalat('Pilih tahun ajaran dan semester terlebih dahulu.')
      return
    }
    setProses(true)
    try {
      if (periodeTerpilih) {
        simpanPeriodeId(periodeTerpilih.id)
      } else {
        try {
          localStorage.removeItem(STORAGE_PERIODE_ID)
        } catch {
          /* ignore */
        }
      }
      await loginWithEmail(email.trim(), sandi)
      navigate('/', { replace: true })
    } catch (err) {
      setGalat(err instanceof Error ? err.message : 'Gagal masuk.')
    } finally {
      setProses(false)
    }
  }

  const tombolDisabled =
    proses || periodeLoading || (periodeList.length > 0 && !periodeTerpilih)

  return (
    <div className="auth-shell">
      <aside className="auth-hero" aria-hidden>
        <div className="auth-hero-inner">
          <div className="auth-brand-row">
            <div className="auth-logo-tile">
              <img src="/logo-sdm.png" alt="" className="h-10 w-10 object-contain" />
            </div>
            <div>
              <p className="auth-brand-name">LMS Sekolah</p>
              <p className="auth-brand-sub">SD Muhammadiyah 01 Kukusan</p>
            </div>
          </div>
          <h1 className="auth-hero-title">Ruang belajar digital</h1>
          <p className="auth-hero-text">
            Materi, tugas, kuis, dan TKA — terhubung dengan nilai di aplikasi Penilaian per
            semester.
          </p>
          <div className="auth-hero-pills">
            <div className="auth-hero-pill">
              <strong>Materi &amp; tugas</strong>
              <span>Unggah, kumpul, nilai</span>
            </div>
            <div className="auth-hero-pill">
              <strong>Kuis &amp; TKA</strong>
              <span>Latihan dan penilaian</span>
            </div>
            <div className="auth-hero-pill">
              <strong>Per periode</strong>
              <span>Semester ganjil / genap</span>
            </div>
          </div>
          <div className="auth-hero-quote">
            “Barangsiapa menempuh jalan untuk mencari ilmu, maka Allah akan mudahkan baginya jalan
            menuju surga.”
            <cite>— HR. Muslim</cite>
          </div>
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-panel-card">
          <div className="auth-mobile-brand">
            <div className="auth-logo-tile auth-logo-tile--light">
              <img src="/logo-sdm.png" alt="" className="h-8 w-8 object-contain" />
            </div>
            <div>
              <strong>LMS Sekolah</strong>
              <span>SD Muhammadiyah 01 Kukusan</span>
            </div>
          </div>

          <div className="auth-tabs">
            <Link to="/siswa/masuk" className="auth-tab">
              Siswa
            </Link>
            <button type="button" className="auth-tab auth-tab--active">
              Staf
            </button>
          </div>

          <h2 className="auth-panel-title">Assalamu&apos;alaikum wr. wb.</h2>
          <p className="auth-panel-sub">
            Pilih tahun ajaran &amp; semester, lalu masuk dengan akun yang sama dengan aplikasi
            Penilaian.
          </p>

          {galat && <div className="auth-alert auth-alert--error">{galat}</div>}

          <form onSubmit={kirim} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="auth-field">
                <label htmlFor="tahun-ajaran">Tahun ajaran</label>
                <select
                  id="tahun-ajaran"
                  value={tahunPilih}
                  disabled={periodeLoading || daftarTahun.length === 0}
                  onChange={(e) => setTahunPilih(e.target.value)}
                  required={periodeList.length > 0}
                >
                  {periodeLoading && <option value="">Memuat…</option>}
                  {!periodeLoading && daftarTahun.length === 0 && (
                    <option value="">Belum ada periode</option>
                  )}
                  {daftarTahun.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div className="auth-field">
                <label htmlFor="semester">Semester</label>
                <select
                  id="semester"
                  value={semesterPilih}
                  disabled={periodeLoading || daftarSemester.length === 0}
                  onChange={(e) => setSemesterPilih(e.target.value as '1' | '2' | '')}
                  required={periodeList.length > 0}
                >
                  {daftarSemester.length === 0 && <option value="">—</option>}
                  {daftarSemester.map((s) => (
                    <option key={s} value={s}>
                      {labelSemester(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {periodeTerpilih && (
              <p className="text-xs text-muted">
                Periode kerja: <strong>{labelPeriode(periodeTerpilih)}</strong>
                {periodeTerpilih.isDefault ? ' · default sekolah' : ''}
              </p>
            )}

            <div className="auth-field">
              <label htmlFor="email">Email</label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@sdmuhammadiyah01kks.sch.id"
              />
            </div>
            <div className="auth-field">
              <label htmlFor="sandi">Kata sandi</label>
              <div className="auth-password-wrap">
                <input
                  id="sandi"
                  type={tampilSandi ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={sandi}
                  onChange={(e) => setSandi(e.target.value)}
                />
                <button
                  type="button"
                  className="auth-toggle-visibility"
                  onClick={() => setTampilSandi((v) => !v)}
                  aria-label={tampilSandi ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {tampilSandi ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>
            </div>
            <button type="submit" className="auth-btn-primary" disabled={tombolDisabled}>
              {proses ? 'Memeriksa…' : periodeLoading ? 'Memuat periode…' : 'Masuk'}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-muted">
            Siswa:{' '}
            <Link to="/siswa/masuk" className="font-medium text-muh-600 hover:underline">
              masuk dengan kelas &amp; NISN
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
