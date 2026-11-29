/**
 * Tab «Latihan mandiri» di halaman Kuis siswa.
 * Generate dari bank (via CF), kerjakan, skor total saja → tercatat ke lms_latihan_mandiri.
 *
 * Safeguard (ANTIREGRESI §Latihan.Mandiri.Draf):
 * - Progress disimpan di localStorage selama sesi belum dikirim.
 * - Gagal kirim / gagal render soal TIDAK membuang sesi kembali ke form.
 * - Kelas CSS selaras siswa.css (.sw-kuis-nav, .sw-kuis-nav-btn).
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import SoalTampil from '../../components/soal/SoalTampil'
import SoalErrorBoundary from '../../components/SoalErrorBoundary'
import {
  daftarPaketLatihanMandiri,
  generateLatihanMandiri,
  selesaiLatihanMandiri,
} from '../../lib/latihanMandiri'
import type { JawabanSoal, Soal } from '../../types/soal'
import {
  JUMLAH_LATIHAN_MANDIRI,
  NAMA_TIPE_LATIHAN,
  TIPE_LATIHAN_MANDIRI,
  type HasilLatihanMandiri,
  type JumlahLatihanMandiri,
  type PaketLatihanMeta,
  type TipeLatihanMandiri,
} from '../../types/latihanMandiri'
import SiswaIcon from './SiswaIcon'
import '../../styles/soal.css'

type Fase = 'pilih' | 'kerja' | 'hasil'

type SesiKerja = {
  sesiId: string
  mapel: string
  paketJudul: string
  soal: Soal[]
  totalPoin: number
}

type DrafLokal = {
  sesi: SesiKerja
  jawaban: Record<string, JawabanSoal>
  idx: number
  updatedAt: number
}

const DRAF_PREFIX = 'lms_latihan_mandiri_v1_'

function drafKey(siswaId: string) {
  return `${DRAF_PREFIX}${siswaId}`
}

function loadDraf(siswaId: string): DrafLokal | null {
  if (!siswaId) return null
  try {
    const raw = localStorage.getItem(drafKey(siswaId))
    if (!raw) return null
    const p = JSON.parse(raw) as DrafLokal
    if (!p?.sesi?.sesiId || !Array.isArray(p.sesi.soal) || p.sesi.soal.length === 0) return null
    if (typeof p.jawaban !== 'object' || p.jawaban == null) p.jawaban = {}
    if (typeof p.idx !== 'number' || p.idx < 0) p.idx = 0
    if (p.idx >= p.sesi.soal.length) p.idx = p.sesi.soal.length - 1
    return p
  } catch {
    return null
  }
}

function saveDraf(siswaId: string, d: Omit<DrafLokal, 'updatedAt'>) {
  if (!siswaId) return
  try {
    localStorage.setItem(
      drafKey(siswaId),
      JSON.stringify({ ...d, updatedAt: Date.now() } satisfies DrafLokal),
    )
  } catch {
    /* quota */
  }
}

function clearDraf(siswaId: string) {
  if (!siswaId) return
  try {
    localStorage.removeItem(drafKey(siswaId))
  } catch {
    /* ignore */
  }
}

function formatPersen(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function soalValid(s: unknown): s is Soal {
  return !!s && typeof s === 'object' && typeof (s as Soal).id === 'string' && !!(s as Soal).tipe
}

export default function SiswaLatihanMandiri({ siswaId }: { siswaId: string }) {
  const [fase, setFase] = useState<Fase>('pilih')
  const [paketList, setPaketList] = useState<PaketLatihanMeta[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [drafTersedia, setDrafTersedia] = useState<DrafLokal | null>(null)

  // Form
  const [mapelPilih, setMapelPilih] = useState('')
  const [paketId, setPaketId] = useState('')
  const [jumlah, setJumlah] = useState<JumlahLatihanMandiri>(15)
  const [tipePilih, setTipePilih] = useState<TipeLatihanMandiri[]>(['pg'])

  // Kerja
  const [sesi, setSesi] = useState<SesiKerja | null>(null)
  const [jawaban, setJawaban] = useState<Record<string, JawabanSoal>>({})
  const [idx, setIdx] = useState(0)
  const [confirmKeluar, setConfirmKeluar] = useState(false)

  // Hasil
  const [hasil, setHasil] = useState<HasilLatihanMandiri | null>(null)

  const muatPaket = useCallback(async () => {
    setError('')
    try {
      const list = await daftarPaketLatihanMandiri()
      setPaketList(list)
    } catch (e: unknown) {
      setPaketList([])
      setError(e instanceof Error ? e.message : 'Gagal memuat bank soal')
    }
  }, [])

  // Muat draf lokal + daftar paket saat mount
  useEffect(() => {
    const d = loadDraf(siswaId)
    if (d) {
      setDrafTersedia(d)
      // Auto-lanjut jika ada draf (hindari hilang saat reload / pindah tab)
      setSesi(d.sesi)
      setJawaban(d.jawaban)
      setIdx(Math.min(Math.max(0, d.idx), d.sesi.soal.length - 1))
      setFase('kerja')
      setDrafTersedia(null)
    }
    void muatPaket()
  }, [siswaId, muatPaket])

  // Persist draf saat mengerjakan
  useEffect(() => {
    if (fase !== 'kerja' || !sesi || !siswaId) return
    saveDraf(siswaId, { sesi, jawaban, idx })
  }, [fase, sesi, jawaban, idx, siswaId])

  const daftarMapel = useMemo(() => {
    if (!paketList) return [] as string[]
    return [...new Set(paketList.map((p) => p.mapel).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'id'),
    )
  }, [paketList])

  const paketMapel = useMemo(() => {
    if (!paketList || !mapelPilih) return [] as PaketLatihanMeta[]
    return paketList.filter((p) => p.mapel === mapelPilih)
  }, [paketList, mapelPilih])

  const paketAktif = useMemo(
    () => paketMapel.find((p) => p.id === paketId) ?? null,
    [paketMapel, paketId],
  )

  useEffect(() => {
    setPaketId('')
  }, [mapelPilih])

  useEffect(() => {
    if (!paketAktif) return
    const tersedia = TIPE_LATIHAN_MANDIRI.filter((t) => (paketAktif.jumlahPerTipe[t] ?? 0) > 0)
    setTipePilih((prev) => {
      const keep = prev.filter((t) => tersedia.includes(t))
      return keep.length > 0 ? keep : tersedia.slice(0, 1)
    })
  }, [paketAktif])

  const totalKandidat = useMemo(() => {
    if (!paketAktif) return 0
    return tipePilih.reduce((acc, t) => acc + (paketAktif.jumlahPerTipe[t] ?? 0), 0)
  }, [paketAktif, tipePilih])

  function toggleTipe(t: TipeLatihanMandiri) {
    setTipePilih((prev) => {
      if (prev.includes(t)) {
        if (prev.length === 1) return prev
        return prev.filter((x) => x !== t)
      }
      return [...prev, t]
    })
  }

  async function buatLatihan() {
    if (!paketId || tipePilih.length === 0) return
    if (totalKandidat < jumlah) {
      setError(`Soal tersedia hanya ${totalKandidat}. Pilih jumlah atau bentuk lain.`)
      return
    }
    setBusy(true)
    setError('')
    try {
      const gen = await generateLatihanMandiri({
        paketId,
        jumlah,
        tipe: tipePilih,
      })
      const soalMentah = Array.isArray(gen.soal) ? gen.soal : []
      const soal = soalMentah.filter(soalValid) as Soal[]
      if (soal.length === 0) {
        throw new Error('Tidak ada soal valid yang dihasilkan. Coba paket atau bentuk lain.')
      }
      if (!gen.sesiId) {
        throw new Error('Sesi latihan tidak valid. Coba lagi.')
      }
      const sesiBaru: SesiKerja = {
        sesiId: gen.sesiId,
        mapel: gen.mapel || mapelPilih,
        paketJudul: gen.paketJudul || paketAktif?.judul || 'Latihan',
        soal,
        totalPoin: Number(gen.totalPoin) || soal.reduce((a, s) => a + (Number(s.poin) || 1), 0),
      }
      setSesi(sesiBaru)
      setJawaban({})
      setIdx(0)
      setHasil(null)
      setDrafTersedia(null)
      saveDraf(siswaId, { sesi: sesiBaru, jawaban: {}, idx: 0 })
      setFase('kerja')
    } catch (e: unknown) {
      // Tetap di form — jangan hapus draf lama jika ada
      setError(e instanceof Error ? e.message : 'Gagal membuat latihan. Periksa koneksi lalu coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  async function kirimJawaban() {
    if (!sesi) return
    setBusy(true)
    setError('')
    try {
      const h = await selesaiLatihanMandiri({
        sesiId: sesi.sesiId,
        jawaban,
      })
      clearDraf(siswaId)
      setHasil(h)
      setSesi(null)
      setJawaban({})
      setFase('hasil')
    } catch (e: unknown) {
      // PENTING: tetap di mode kerja + draf tetap ada
      setError(
        e instanceof Error
          ? e.message
          : 'Gagal mengirim jawaban. Jawabanmu masih tersimpan — coba kirim lagi.',
      )
    } finally {
      setBusy(false)
    }
  }

  function buangDrafDanKeluar() {
    clearDraf(siswaId)
    setConfirmKeluar(false)
    setSesi(null)
    setJawaban({})
    setIdx(0)
    setError('')
    setDrafTersedia(null)
    setFase('pilih')
  }

  // Sembunyikan nav saat mengerjakan
  useEffect(() => {
    if (fase !== 'kerja') return
    const nav = document.querySelector('.sw-nav') as HTMLElement | null
    const main = document.querySelector('.sw-main') as HTMLElement | null
    if (nav) nav.style.display = 'none'
    if (main) main.classList.add('sw-main--kuis')
    return () => {
      if (nav) nav.style.display = ''
      if (main) main.classList.remove('sw-main--kuis')
    }
  }, [fase])

  // Guard: fase kerja tapi sesi hilang → pulihkan dari localStorage
  useEffect(() => {
    if (fase !== 'kerja') return
    if (sesi && Array.isArray(sesi.soal) && sesi.soal.length > 0) return
    const d = loadDraf(siswaId)
    if (d?.sesi?.soal?.length) {
      setSesi(d.sesi)
      setJawaban(d.jawaban ?? {})
      setIdx(Math.min(Math.max(0, d.idx), d.sesi.soal.length - 1))
      setError('')
      return
    }
    setFase('pilih')
    setError('Sesi latihan tidak lengkap. Silakan buat latihan baru.')
  }, [fase, sesi, siswaId])

  // ——— Hasil ———
  if (fase === 'hasil' && hasil) {
    return (
      <div className="space-y-5">
        <div className="sw-kat-head">
          <div className="sw-page-head sw-tone-violet">
            <span className="sw-page-ico" aria-hidden>
              <SiswaIcon name="target" size={26} />
            </span>
            <div className="min-w-0">
              <h1 className="sw-page-title">Hasil latihan mandiri</h1>
              <p className="sw-page-sub">
                {hasil.mapel}
                {hasil.paketJudul ? ` · ${hasil.paketJudul}` : ''}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-violet-100 bg-violet-50/60 p-5 text-center space-y-2">
          <div className="text-4xl font-bold text-violet-800 tabular-nums">
            {formatPersen(hasil.persen)}
          </div>
          <div className="text-sm text-violet-700">dari skala 100</div>
          <div className="text-sm text-slate-600 pt-1">
            Skor {formatPersen(hasil.skorOtomatis)} / {hasil.totalPoin} poin · {hasil.benar} benar ·{' '}
            {hasil.salah} belum tepat · {hasil.jumlahSoal} soal
          </div>
          <p className="text-xs text-slate-500 pt-2">
            Hasil latihan ini otomatis tercatat untuk orang tua di portal.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="lms-btn-primary text-sm"
            onClick={() => {
              setHasil(null)
              setFase('pilih')
              void muatPaket()
            }}
          >
            Buat latihan lagi
          </button>
        </div>
      </div>
    )
  }

  // ——— Kerjakan ———
  if (fase === 'kerja') {
    if (!sesi || !Array.isArray(sesi.soal) || sesi.soal.length === 0) {
      return (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-600">
          Memulihkan latihan…
        </div>
      )
    }

    const soalList = sesi.soal
    const safeIdx = Math.min(Math.max(0, idx), soalList.length - 1)
    const soal = soalList[safeIdx]
    const seed = `${siswaId}:${sesi.sesiId}`
    const sudahJawab = (id: string) => {
      const v = jawaban[id]
      if (v == null || v === '') return false
      if (Array.isArray(v) && v.length === 0) return false
      if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) return false
      return true
    }
    const nJawab = soalList.filter((s) => s?.id && sudahJawab(s.id)).length

    const navButtons = soalList.map((s, i) => {
      const aktif = i === safeIdx
      const jawab = s?.id ? sudahJawab(s.id) : false
      return (
        <button
          key={s?.id || `n-${i}`}
          type="button"
          className={`sw-kuis-nav-btn${aktif ? ' sw-kuis-nav-btn--aktif' : ''}${
            jawab && !aktif ? ' sw-kuis-nav-btn--jawab' : ''
          }`}
          onClick={() => setIdx(i)}
          aria-current={aktif ? 'true' : undefined}
          aria-label={`Soal ${i + 1}${jawab ? ', sudah dijawab' : ''}`}
        >
          {i + 1}
        </button>
      )
    })

    return (
      <div className="sw-kuis-kerja lm-kerja">
        <header className="sw-kuis-kerja-head">
          <button
            type="button"
            className="sw-kuis-keluar shrink-0"
            onClick={() => setConfirmKeluar(true)}
          >
            ← Keluar
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-800 truncate text-sm sm:text-base">
              {sesi.paketJudul}
            </div>
            <div className="text-xs text-slate-500">
              Latihan mandiri · {sesi.mapel} · {nJawab}/{soalList.length} dijawab
            </div>
          </div>
        </header>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        {/* Mobile: strip nomor horizontal hemat ruang */}
        <div className="lm-nav-mobile" aria-label="Nomor soal">
          <div className="lm-nav-mobile-scroll">{navButtons}</div>
        </div>

        <div className="sw-kuis-kerja-body">
          {/* Desktop: panel samping */}
          <aside className="sw-kuis-nav lm-nav-desktop" aria-label="Nomor soal">
            <div className="sw-kuis-nav-grid">{navButtons}</div>
            <div className="sw-kuis-nav-legend">
              <span>
                <i className="sw-kuis-dot sw-kuis-dot--aktif" /> Aktif
              </span>
              <span>
                <i className="sw-kuis-dot sw-kuis-dot--jawab" /> Dijawab
              </span>
            </div>
          </aside>

          <div className="sw-kuis-soal min-w-0">
            {soalValid(soal) ? (
              <SoalErrorBoundary key={soal.id}>
                <SoalTampil
                  soal={soal}
                  nomor={safeIdx + 1}
                  jawaban={jawaban[soal.id]}
                  onJawab={(j) => setJawaban((prev) => ({ ...prev, [soal.id]: j }))}
                  seed={seed}
                />
              </SoalErrorBoundary>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Soal nomor {safeIdx + 1} tidak dapat ditampilkan. Coba nomor lain, atau kirim jawaban
                yang sudah diisi.
                <div className="mt-2 flex flex-wrap gap-2">
                  {safeIdx < soalList.length - 1 && (
                    <button
                      type="button"
                      className="lms-btn-primary text-sm"
                      onClick={() => setIdx(safeIdx + 1)}
                    >
                      Soal berikutnya
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="sw-kuis-kerja-foot">
          <button
            type="button"
            disabled={safeIdx === 0}
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
            className="lms-btn-secondary text-sm"
          >
            ← Prev
          </button>
          <div className="sw-kuis-foot-meta">
            {safeIdx + 1} / {soalList.length}
          </div>
          {safeIdx < soalList.length - 1 ? (
            <button
              type="button"
              onClick={() => setIdx((i) => Math.min(soalList.length - 1, i + 1))}
              className="lms-btn-primary text-sm"
            >
              Next →
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void kirimJawaban()}
              className="lms-btn-primary text-sm"
            >
              {busy ? 'Mengirim…' : 'Selesai & Kirim'}
            </button>
          )}
        </footer>

        {confirmKeluar && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-xl">
              <h2 className="text-base font-bold text-slate-800">Keluar dari latihan?</h2>
              <p className="text-sm text-slate-600">
                Jawaban tersimpan di perangkat ini. Kamu bisa melanjutkan nanti selama belum mengirim.
                Pilih «Buang latihan» jika ingin menghapus draf.
              </p>
              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="lms-btn-secondary text-sm"
                  onClick={() => setConfirmKeluar(false)}
                >
                  Lanjut
                </button>
                <button
                  type="button"
                  className="lms-btn-secondary text-sm"
                  onClick={() => {
                    // Keluar tapi simpan draf
                    setConfirmKeluar(false)
                    if (sesi) saveDraf(siswaId, { sesi, jawaban, idx: safeIdx })
                    setFase('pilih')
                    setDrafTersedia(loadDraf(siswaId))
                    // Jangan null-kan sesi di storage; state form boleh bersih
                    setSesi(null)
                  }}
                >
                  Simpan & keluar
                </button>
                <button type="button" className="lms-btn-primary text-sm" onClick={buangDrafDanKeluar}>
                  Buang latihan
                </button>
              </div>
            </div>
          </div>
        )}

        <style>{`
          /* Mobile strip nomor — hemat vertikal */
          .lm-nav-mobile { display: none; }
          .lm-nav-desktop { display: block; }
          @media (max-width: 767px) {
            .lm-nav-mobile { display: block; }
            .lm-nav-desktop { display: none !important; }
            .lm-nav-mobile-scroll {
              display: flex;
              gap: 0.35rem;
              overflow-x: auto;
              -webkit-overflow-scrolling: touch;
              padding: 0.15rem 0.1rem 0.35rem;
              scrollbar-width: thin;
            }
            .lm-nav-mobile-scroll .sw-kuis-nav-btn {
              flex: 0 0 2rem;
              width: 2rem;
              height: 2rem;
            }
            .lm-kerja .sw-kuis-kerja-body {
              grid-template-columns: 1fr !important;
            }
          }
        `}</style>
      </div>
    )
  }

  // ——— Form pilih ———
  return (
    <div className="space-y-5">
      {drafTersedia && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <div className="min-w-0 text-sm text-emerald-900">
            <div className="font-semibold">Ada latihan belum selesai</div>
            <div className="text-emerald-800/80 truncate">
              {drafTersedia.sesi.paketJudul} · {drafTersedia.sesi.mapel}
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="lms-btn-primary text-sm"
              onClick={() => {
                const d = loadDraf(siswaId) || drafTersedia
                setSesi(d.sesi)
                setJawaban(d.jawaban)
                setIdx(Math.min(Math.max(0, d.idx), d.sesi.soal.length - 1))
                setDrafTersedia(null)
                setError('')
                setFase('kerja')
              }}
            >
              Lanjutkan
            </button>
            <button
              type="button"
              className="lms-btn-secondary text-sm"
              onClick={() => {
                clearDraf(siswaId)
                setDrafTersedia(null)
              }}
            >
              Buang
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-fuchsia-50 p-4 sm:p-5 space-y-2">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-600 text-white">
            <SiswaIcon name="target" size={22} />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-violet-950">Buat latihan sendiri</h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pilih bank soal, jumlah, dan bentuk. Sistem menyusun soal acak. Skor otomatis masuk ke
              portal orang tua — bukan nilai rapor.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {paketList === null && <p className="text-slate-500">Memuat bank soal…</p>}

      {paketList && paketList.length === 0 && (
        <div className="sw-kat-empty">
          <div className="sw-kat-card-icon bg-violet-50 text-violet-700" aria-hidden>
            <SiswaIcon name="target" size={28} />
          </div>
          <p className="sw-kat-empty-title">Belum ada bank soal siap</p>
          <p className="sw-kat-empty-desc">
            Guru belum menyiapkan paket bank soal berstatus «siap» untuk kelasmu, atau belum ada soal
            pilihan ganda / benar-salah / menjodohkan yang cukup.
          </p>
          <button type="button" className="lms-btn-secondary text-sm mt-2" onClick={() => void muatPaket()}>
            Coba muat ulang
          </button>
        </div>
      )}

      {paketList && paketList.length > 0 && (
        <div className="space-y-4 max-w-xl">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-slate-700">Mata pelajaran</span>
            <select
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
              value={mapelPilih}
              onChange={(e) => setMapelPilih(e.target.value)}
            >
              <option value="">— Pilih mapel —</option>
              {daftarMapel.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>

          {mapelPilih && (
            <label className="block space-y-1">
              <span className="text-sm font-medium text-slate-700">Bank soal</span>
              <select
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm"
                value={paketId}
                onChange={(e) => setPaketId(e.target.value)}
              >
                <option value="">— Pilih paket —</option>
                {paketMapel.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.judul}
                    {p.totalAuto ? ` (${p.totalAuto} soal otomatis)` : ''}
                  </option>
                ))}
              </select>
              {paketAktif?.deskripsi ? (
                <span className="block text-xs text-slate-500 mt-1">{paketAktif.deskripsi}</span>
              ) : null}
            </label>
          )}

          {paketAktif && (
            <>
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-700">Jumlah soal</legend>
                <div className="flex flex-wrap gap-2">
                  {JUMLAH_LATIHAN_MANDIRI.map((n) => (
                    <button
                      key={n}
                      type="button"
                      className={`sw-kat-chip${jumlah === n ? ' sw-kat-chip--on' : ''}`}
                      onClick={() => setJumlah(n)}
                      aria-pressed={jumlah === n}
                    >
                      {n} soal
                    </button>
                  ))}
                </div>
              </fieldset>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-slate-700">Bentuk soal</legend>
                <div className="flex flex-wrap gap-2">
                  {TIPE_LATIHAN_MANDIRI.map((t) => {
                    const n = paketAktif.jumlahPerTipe[t] ?? 0
                    const disabled = n === 0
                    const on = tipePilih.includes(t)
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={disabled}
                        className={`sw-kat-chip${on ? ' sw-kat-chip--on' : ''}${
                          disabled ? ' opacity-40 cursor-not-allowed' : ''
                        }`}
                        onClick={() => !disabled && toggleTipe(t)}
                        aria-pressed={on}
                        title={disabled ? 'Tidak ada soal tipe ini di paket' : undefined}
                      >
                        {NAMA_TIPE_LATIHAN[t]}
                        <span className="sw-kat-chip-n">{n}</span>
                      </button>
                    )
                  })}
                </div>
                <p className="text-xs text-slate-500">
                  Tersedia untuk pilihanmu: {totalKandidat} soal
                  {totalKandidat < jumlah ? ' — kurang dari jumlah yang dipilih' : ''}
                </p>
              </fieldset>

              <button
                type="button"
                className="lms-btn-primary text-sm"
                disabled={busy || !paketId || tipePilih.length === 0 || totalKandidat < jumlah}
                onClick={() => void buatLatihan()}
              >
                {busy ? 'Menyusun soal…' : 'Buat latihan'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
