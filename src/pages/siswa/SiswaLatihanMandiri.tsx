/**
 * Tab «Latihan mandiri» di halaman Kuis siswa.
 * Generate dari bank (via CF), kerjakan, skor total saja → tercatat ke lms_latihan_mandiri.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SoalTampil from '../../components/soal/SoalTampil'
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

function formatPersen(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

export default function SiswaLatihanMandiri({ siswaId }: { siswaId: string }) {
  const [fase, setFase] = useState<Fase>('pilih')
  const [paketList, setPaketList] = useState<PaketLatihanMeta[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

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

  useEffect(() => {
    void muatPaket()
  }, [muatPaket])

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

  // Saat mapel berubah, reset paket
  useEffect(() => {
    setPaketId('')
  }, [mapelPilih])

  // Default tipe yang tersedia di paket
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
      const soal = (Array.isArray(gen.soal) ? gen.soal : []) as Soal[]
      if (soal.length === 0) throw new Error('Tidak ada soal yang dihasilkan.')
      setSesi({
        sesiId: gen.sesiId,
        mapel: gen.mapel,
        paketJudul: gen.paketJudul,
        soal,
        totalPoin: gen.totalPoin,
      })
      setJawaban({})
      setIdx(0)
      setHasil(null)
      setFase('kerja')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Gagal membuat latihan')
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
      setHasil(h)
      setSesi(null)
      setFase('hasil')
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Gagal mengirim jawaban')
    } finally {
      setBusy(false)
    }
  }

  // Sembunyikan nav saat mengerjakan (sama kontrak SiswaKuis)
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
  if (fase === 'kerja' && sesi) {
    const soalList = sesi.soal
    const soal = soalList[idx]
    const seed = `${siswaId}:${sesi.sesiId}`
    const sudahJawab = (id: string) => {
      const v = jawaban[id]
      if (v == null || v === '') return false
      if (Array.isArray(v) && v.length === 0) return false
      if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) return false
      return true
    }
    const nJawab = soalList.filter((s) => sudahJawab(s.id)).length

    return (
      <div className="sw-kuis-kerja">
        <header className="sw-kuis-kerja-head">
          <button
            type="button"
            className="lms-btn-secondary text-sm shrink-0"
            onClick={() => setConfirmKeluar(true)}
          >
            ← Keluar
          </button>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-slate-800 truncate">{sesi.paketJudul}</div>
            <div className="text-xs text-slate-500">
              Latihan mandiri · {sesi.mapel} · {nJawab}/{soalList.length} dijawab
            </div>
          </div>
        </header>

        {error && <div className="px-3 text-sm text-red-600">{error}</div>}

        <div className="sw-kuis-kerja-body">
          <aside className="sw-kuis-nav-soal" aria-label="Nomor soal">
            <div className="sw-kuis-nav-grid">
              {soalList.map((s, i) => {
                const aktif = i === idx
                const jawab = sudahJawab(s.id)
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`sw-kuis-nomor${aktif ? ' sw-kuis-nomor--aktif' : ''}${
                      jawab ? ' sw-kuis-nomor--jawab' : ''
                    }`}
                    onClick={() => setIdx(i)}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
            <div className="sw-kuis-nav-legenda text-xs text-slate-500 space-y-1 mt-2">
              <span>
                <i className="sw-kuis-dot sw-kuis-dot--aktif" /> Sedang dikerjakan
              </span>
              <span>
                <i className="sw-kuis-dot sw-kuis-dot--jawab" /> Sudah dijawab
              </span>
            </div>
          </aside>

          <div className="sw-kuis-soal min-w-0">
            {soal && (
              <SoalTampil
                soal={soal}
                nomor={idx + 1}
                jawaban={jawaban[soal.id]}
                onJawab={(j) => setJawaban((prev) => ({ ...prev, [soal.id]: j }))}
                seed={seed}
              />
            )}
          </div>
        </div>

        <footer className="sw-kuis-kerja-foot">
          <button
            type="button"
            disabled={idx === 0}
            onClick={() => setIdx((i) => i - 1)}
            className="lms-btn-secondary text-sm"
          >
            ← Sebelumnya
          </button>
          <div className="sw-kuis-foot-meta">
            {idx + 1} / {soalList.length}
          </div>
          {idx < soalList.length - 1 ? (
            <button type="button" onClick={() => setIdx((i) => i + 1)} className="lms-btn-primary text-sm">
              Berikutnya →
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
                Jawaban belum dikirim akan hilang. Hasil hanya tercatat setelah kamu menekan «Selesai
                &amp; Kirim».
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  className="lms-btn-secondary text-sm"
                  onClick={() => setConfirmKeluar(false)}
                >
                  Lanjut mengerjakan
                </button>
                <button
                  type="button"
                  className="lms-btn-primary text-sm"
                  onClick={() => {
                    setConfirmKeluar(false)
                    setSesi(null)
                    setJawaban({})
                    setFase('pilih')
                  }}
                >
                  Keluar
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    )
  }

  // ——— Form pilih ———
  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-violet-100 bg-gradient-to-br from-violet-50 to-white p-4 sm:p-5 space-y-1">
        <h2 className="text-base font-bold text-violet-900">Latihan mandiri</h2>
        <p className="text-sm text-slate-600">
          Pilih bank soal, jumlah, dan bentuk soal. Sistem menyusun latihan acak untukmu. Hasil skor
          otomatis tercatat untuk orang tua. Bukan penilaian resmi.
        </p>
      </div>

      {error && <div className="text-sm text-red-600">{error}</div>}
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
                {busy ? 'Menyusun…' : 'Buat latihan'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
