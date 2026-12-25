import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { filterByPeriode } from '../../lib/filterPeriode'
import { ambilPeriodeAktif } from '../../lib/periodeAkademik'
import { collection, doc, getDoc, query, where, getDocs } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../../lib/firebase'
import { useSiswa } from '../../context/SiswaContext'
import type { KuisLms, SoalKuis } from '../../types/kuis'
import { adalahMapelTka } from '../../lib/tkaAkses'
import { NAMA_JENIS_PENILAIAN_SISWA } from '../../types/kuis'
import type { JawabanSoal } from '../../types/soal'
import SoalTampil from '../../components/soal/SoalTampil'
import StimulusSoal, { punyaStimulus } from '../../components/soal/StimulusSoal'
import SoalErrorBoundary from '../../components/SoalErrorBoundary'
import SiswaIcon from './SiswaIcon'
import SiswaLatihanMandiri from './SiswaLatihanMandiri'
import { aksenMapel } from '../../lib/uiAksen'
import '../../styles/soal.css'
import '../../styles/tka.css'

const PROGRESS_PREFIX = 'lms_kuis_progress_v2_'
/** Ukuran huruf dibagi dengan halaman TKA (kunci sama) agar preferensi siswa konsisten. */
const ZOOM_KEY = 'tka_zoom_v1'

type Progress = {
  jawaban: Record<string, JawabanSoal>
  idx: number
  /** Draf lama (sebelum timer berbasis tenggat). Hanya dibaca untuk migrasi, tidak ditulis lagi. */
  sisaDetik?: number
  /** Penanda ragu-ragu (id soal). */
  ragu?: string[]
  /** Waktu mulai (ms epoch) — dasar tenggat timer. */
  mulaiMs?: number
  updatedAt: number
}

/** Ringkasan satu percobaan dari lms_jawaban. */
export type RiwayatPercobaan = {
  id: string
  skorOtomatis: number
  totalPoin: number
  percobaan: number
  status: string
  createdAtMs: number
}

/** Filter status di daftar kuis siswa. */
export type FilterStatusKuis = 'semua' | 'belum' | 'sudah' | 'draf'

const FILTER_STATUS_LABEL: Record<FilterStatusKuis, string> = {
  semua: 'Semua',
  belum: 'Belum dikerjakan',
  sudah: 'Sudah dikerjakan',
  draf: 'Draf tersimpan',
}

function statusKuisSiswa(
  k: KuisLms,
  siswaId: string,
  riwayat: RiwayatPercobaan[],
): FilterStatusKuis {
  if (riwayat.length > 0) return 'sudah'
  const saved = siswaId ? loadProgress(siswaId, k.id) : null
  const nJawab = saved ? Object.keys(saved.jawaban ?? {}).length : 0
  if (nJawab > 0) return 'draf'
  return 'belum'
}

function progressKey(siswaId: string, kuisId: string) {
  return `${PROGRESS_PREFIX}${siswaId}_${kuisId}`
}

function loadProgress(siswaId: string, kuisId: string): Progress | null {
  if (!siswaId || !kuisId) return null
  try {
    const raw = localStorage.getItem(progressKey(siswaId, kuisId))
    if (!raw) return null
    const p = JSON.parse(raw) as Progress
    if (!p || typeof p !== 'object') return null
    if (typeof p.jawaban !== 'object' || p.jawaban == null) p.jawaban = {}
    return p
  } catch {
    return null
  }
}

function saveProgress(siswaId: string, kuisId: string, p: Progress) {
  if (!siswaId || !kuisId) return
  try {
    localStorage.setItem(
      progressKey(siswaId, kuisId),
      JSON.stringify({ ...p, updatedAt: Date.now() }),
    )
  } catch {
    /* quota */
  }
}

function clearProgress(siswaId: string, kuisId: string) {
  if (!siswaId || !kuisId) return
  try {
    localStorage.removeItem(progressKey(siswaId, kuisId))
  } catch {
    /* ignore */
  }
}

/** Waktu mulai pengerjaan: dari draf (mulaiMs), migrasi draf lama (sisaDetik), atau sekarang. */
function tentukanMulai(saved: Progress | null, durasiMenit: number): number {
  const now = Date.now()
  if (saved && typeof saved.mulaiMs === 'number' && saved.mulaiMs > 0) return saved.mulaiMs
  if (saved && durasiMenit > 0 && typeof saved.sisaDetik === 'number' && saved.sisaDetik >= 0) {
    const terpakai = Math.max(0, durasiMenit * 60 - saved.sisaDetik)
    return now - terpakai * 1000
  }
  return now
}

/** Sisa detik draf untuk kartu daftar (berbasis tenggat; draf lama memakai sisaDetik tersimpan). */
function sisaDrafDetik(durasiMenit: number | undefined, saved: Progress | null): number | undefined {
  if (!saved || !durasiMenit || durasiMenit <= 0) return undefined
  if (typeof saved.mulaiMs === 'number' && saved.mulaiMs > 0) {
    return Math.max(0, Math.ceil((saved.mulaiMs + durasiMenit * 60_000 - Date.now()) / 1000))
  }
  return typeof saved.sisaDetik === 'number' ? saved.sisaDetik : undefined
}

type StatusJawab = 'kosong' | 'sebagian' | 'lengkap'

/** Kosong / sebagian (mis. tabel B/S baru terisi sebagian) / lengkap — sama dengan halaman TKA. */
function statusJawab(soal: SoalKuis, v: JawabanSoal | undefined): StatusJawab {
  if (v == null || v === '') return 'kosong'
  if (Array.isArray(v)) return v.length === 0 ? 'kosong' : 'lengkap'
  if (typeof v === 'object') {
    const n = Object.keys(v).length
    if (n === 0) return 'kosong'
    if (soal.tipe === 'bs') return n < soal.pernyataan.length ? 'sebagian' : 'lengkap'
    if (soal.tipe === 'jodoh') {
      const terisi = Object.values(v as Record<string, string>).filter(Boolean).length
      return terisi < soal.pasangan.length ? 'sebagian' : 'lengkap'
    }
    return 'lengkap'
  }
  return 'lengkap'
}

/**
 * Jika guru mereset draf di server, hapus progress lokal yang lebih lama / sama.
 * Marker: lms_tka_progress_reset/{kuisId}_{siswaId} (koleksi historis TKA, dipakai semua kuis).
 * ANTIREGRESI §101, §126.
 */
async function sinkronProgressSetelahReset(siswaId: string, kuisId: string): Promise<void> {
  if (!siswaId || !kuisId) return
  try {
    const id = `${kuisId}_${siswaId}`.slice(0, 150)
    const snap = await getDoc(doc(db, 'lms_tka_progress_reset', id))
    if (!snap.exists()) return
    const data = snap.data() as { resetAtMs?: number; resetAt?: { toMillis?: () => number } }
    const resetMs =
      Number(data.resetAtMs) ||
      (typeof data.resetAt?.toMillis === 'function' ? data.resetAt.toMillis() : 0)
    if (!resetMs) {
      clearProgress(siswaId, kuisId)
      return
    }
    const lokal = loadProgress(siswaId, kuisId)
    if (!lokal || (Number(lokal.updatedAt) || 0) <= resetMs) {
      clearProgress(siswaId, kuisId)
    }
  } catch {
    /* ignore — jangan gagalkan muat daftar */
  }
}

function tsMs(v: unknown): number {
  if (!v) return 0
  if (typeof v === 'object' && v !== null && 'seconds' in v) {
    return Number((v as { seconds: number }).seconds) * 1000
  }
  if (typeof v === 'number') return v
  return 0
}

/** Skor ke skala 100 (satu desimal bila perlu). */
function skorKe100(skor: number, totalPoin: number): number {
  if (!totalPoin || totalPoin <= 0) return 0
  const n = (Number(skor) / Number(totalPoin)) * 100
  return Math.round(n * 10) / 10
}

/** Teks tampilan: "82,1" (skala 100). */
function formatSkor100(skor: number, totalPoin: number): string {
  const n = skorKe100(skor, totalPoin)
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

async function muatRiwayat(siswaId: string, kuisId: string): Promise<RiwayatPercobaan[]> {
  const q = query(
    collection(db, 'lms_jawaban'),
    where('siswaId', '==', siswaId),
    where('kuisId', '==', kuisId),
  )
  const snap = await getDocs(q)
  const list: RiwayatPercobaan[] = snap.docs.map((d) => {
    const x = d.data()
    return {
      id: d.id,
      skorOtomatis: Number(x.skorOtomatis) || 0,
      totalPoin: Number(x.totalPoin) || 0,
      percobaan: Number(x.percobaan) || 1,
      status: String(x.status || 'selesai'),
      createdAtMs: tsMs(x.createdAt),
    }
  })
  list.sort((a, b) => b.createdAtMs - a.createdAtMs || b.percobaan - a.percobaan)
  return list
}

function formatWaktu(ms: number): string {
  if (!ms) return '—'
  try {
    return new Date(ms).toLocaleString('id-ID', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '—'
  }
}

type ModeKerja = {
  kuis: KuisLms
  /** true = mulai bersih (abaikan progres lokal) */
  dariAwal: boolean
}

type HasilKirim = {
  kuis: KuisLms
  skor: number
  totalPoin: number
  percobaan: number
  status: string
}

function kuisUntukSiswa(k: { aktif?: boolean; modePelaksanaan?: string; mapel?: string }) {
  // Kuis TKA tampil di menu TKA (SiswaTka), bukan di sini (ANTIREGRESI §77).
  return k.aktif === true && k.modePelaksanaan !== 'offline' && !adalahMapelTka(k.mapel)
}

export default function SiswaKuis() {
  const { sesi } = useSiswa()
  const siswaId = sesi?.id ?? ''
  const [list, setList] = useState<KuisLms[] | null>(null)
  const [riwayatMap, setRiwayatMap] = useState<Record<string, RiwayatPercobaan[]>>({})
  const [mode, setMode] = useState<ModeKerja | null>(null)
  const [hasil, setHasil] = useState<HasilKirim | null>(null)
  const [error, setError] = useState('')
  const [konfirmUlangId, setKonfirmUlangId] = useState<string | null>(null)
  const [filterStatus, setFilterStatus] = useState<FilterStatusKuis>('semua')
  const [filterMapel, setFilterMapel] = useState<string>('semua')
  /** Tab utama: kuis guru vs latihan mandiri. */
  const [tabUtama, setTabUtama] = useState<'guru' | 'mandiri'>('guru')

  const muatSemua = useCallback(async () => {
    if (!sesi || !siswaId) return
    setError('')
    try {
      const kls = String(sesi.kelas).toUpperCase()
      const byId = new Map<string, KuisLms>()
      const snap1 = await getDocs(
        query(
          collection(db, 'lms_kuis'),
          where('kelas', '==', kls),
          where('aktif', '==', true),
        ),
      )
      for (const d of snap1.docs) {
        const data = d.data() as Record<string, unknown>
        byId.set(d.id, { ...data, id: d.id } as KuisLms)
      }
      try {
        // Wajib aktif==true agar rules list siswa lolos (dokumen non-aktif di kelasList → permission-denied).
        const snap2 = await getDocs(
          query(
            collection(db, 'lms_kuis'),
            where('kelasList', 'array-contains', kls),
            where('aktif', '==', true),
          ),
        )
        for (const d of snap2.docs) {
          if (byId.has(d.id)) continue
          const data = d.data() as Record<string, unknown>
          const item = { ...data, id: d.id } as KuisLms
          if (item.aktif) byId.set(d.id, item)
        }
      } catch (e) {
        console.warn('SiswaKuis kelasList', e)
      }
      const kuisList = [...byId.values()].filter((k) => kuisUntukSiswa(k))
      let periodeF: { mode: 'aktif'; tahunAjaran: string; semester: '1' | '2' } | null = null
      try {
        const p = await ambilPeriodeAktif()
        periodeF = { mode: 'aktif', tahunAjaran: p.tahunAjaran, semester: p.semester }
      } catch { /* ignore */ }
      setList(filterByPeriode(kuisList, periodeF))

      // Sinkron marker reset draf (guru) → hapus localStorage bila perlu
      await Promise.all(kuisList.map((k) => sinkronProgressSetelahReset(siswaId, k.id)))

      const entries = await Promise.all(
        kuisList.map(async (k) => {
          try {
            return [k.id, await muatRiwayat(siswaId, k.id)] as const
          } catch {
            return [k.id, [] as RiwayatPercobaan[]] as const
          }
        }),
      )
      const riwayat: Record<string, RiwayatPercobaan[]> = {}
      for (const [id, r] of entries) riwayat[id] = r
      setRiwayatMap(riwayat)
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Gagal memuat kuis')
    }
  }, [sesi, siswaId])

  useEffect(() => {
    void muatSemua()
  }, [muatSemua])

  const daftarMapel = useMemo(() => {
    if (!list) return [] as string[]
    const set = new Set<string>()
    for (const k of list) if (k.mapel) set.add(k.mapel)
    return [...set].sort((a, b) => a.localeCompare(b, 'id'))
  }, [list])

  const terfilter = useMemo(() => {
    if (!list) return [] as KuisLms[]
    return list.filter((k) => {
      if (filterMapel !== 'semua' && k.mapel !== filterMapel) return false
      const st = statusKuisSiswa(k, siswaId, riwayatMap[k.id] ?? [])
      if (filterStatus === 'semua') return true
      return st === filterStatus
    })
  }, [list, filterMapel, filterStatus, siswaId, riwayatMap])

  const perMapel = useMemo(() => {
    const map = new Map<string, KuisLms[]>()
    for (const k of terfilter) {
      const m = k.mapel || 'Lainnya'
      const arr = map.get(m) ?? []
      arr.push(k)
      map.set(m, arr)
    }
    // Urut tenggat / judul di dalam mapel
    for (const arr of map.values()) {
      arr.sort((a, b) => (a.judul || '').localeCompare(b.judul || '', 'id'))
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'id'))
      .map(([mapel, items]) => ({ mapel, items }))
  }, [terfilter])

  const hitungStatus = useMemo(() => {
    const c = { semua: 0, belum: 0, sudah: 0, draf: 0 }
    if (!list) return c
    for (const k of list) {
      if (filterMapel !== 'semua' && k.mapel !== filterMapel) continue
      c.semua++
      const st = statusKuisSiswa(k, siswaId, riwayatMap[k.id] ?? [])
      c[st]++
    }
    return c
  }, [list, filterMapel, siswaId, riwayatMap])

  function mulaiBaru(kuis: KuisLms) {
    clearProgress(siswaId, kuis.id)
    setHasil(null)
    setMode({ kuis, dariAwal: true })
  }

  async function lanjutkan(kuis: KuisLms) {
    await sinkronProgressSetelahReset(siswaId, kuis.id)
    setHasil(null)
    setMode({ kuis, dariAwal: false })
  }

  if (hasil) {
    return (
      <HasilLatihan
        hasil={hasil}
        bolehUlang={(hasil.kuis.jenisPenilaian ?? 'latihan') === 'latihan'}
        onKembali={() => {
          setHasil(null)
          void muatSemua()
        }}
        onUlang={() => mulaiBaru(hasil.kuis)}
      />
    )
  }

  if (mode && siswaId) {
    return (
      <KerjakanKuis
        kuis={mode.kuis}
        siswaId={siswaId}
        dariAwal={mode.dariAwal}
        onSelesai={() => {
          setMode(null)
          void muatSemua()
        }}
        onKirimSukses={(h) => {
          setMode(null)
          setHasil(h)
          void muatSemua()
        }}
      />
    )
  }

  return (
    <div className="space-y-5">
      <div className="sw-kat-head">
        <div className="sw-page-head sw-tone-violet">
          <span className="sw-page-ico" aria-hidden>
            <SiswaIcon name="target" size={26} />
          </span>
          <div className="min-w-0">
            <h1 className="sw-page-title">Kuis</h1>
            <p className="sw-page-sub">Pilih jenis kuis di bawah — dari guru atau buat sendiri</p>
          </div>
        </div>
        {list && list.length > 0 && (
          <div className="sw-kat-stats" aria-label="Ringkasan kuis">
            <div className="sw-kat-stat">
              <span className="sw-kat-stat-n">{hitungStatus.semua}</span>
              <span className="sw-kat-stat-l">Aktif</span>
            </div>
            <div className="sw-kat-stat">
              <span className="sw-kat-stat-n">{hitungStatus.belum}</span>
              <span className="sw-kat-stat-l">Belum</span>
            </div>
            <div className="sw-kat-stat">
              <span className="sw-kat-stat-n">{hitungStatus.sudah}</span>
              <span className="sw-kat-stat-l">Selesai</span>
            </div>
            {hitungStatus.draf > 0 && (
              <div className="sw-kat-stat">
                <span className="sw-kat-stat-n">{hitungStatus.draf}</span>
                <span className="sw-kat-stat-l">Draf</span>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="tablist" aria-label="Jenis kuis">
        <button
          type="button"
          role="tab"
          aria-selected={tabUtama === 'guru'}
          onClick={() => setTabUtama('guru')}
          className={`text-left rounded-2xl border-2 p-4 transition shadow-sm ${
            tabUtama === 'guru'
              ? 'border-violet-600 bg-violet-50 ring-2 ring-violet-200'
              : 'border-slate-200 bg-white hover:border-violet-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              tabUtama === 'guru' ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-700'
            }`}>
              <SiswaIcon name="target" size={22} />
            </span>
            <div className="min-w-0">
              <div className="font-bold text-slate-900">Kuis dari guru</div>
              <div className="text-xs text-slate-500 mt-0.5 leading-snug">
                Latihan & penilaian yang dibagikan gurumu
              </div>
            </div>
          </div>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tabUtama === 'mandiri'}
          onClick={() => setTabUtama('mandiri')}
          className={`text-left rounded-2xl border-2 p-4 transition shadow-sm ${
            tabUtama === 'mandiri'
              ? 'border-fuchsia-600 bg-fuchsia-50 ring-2 ring-fuchsia-200'
              : 'border-slate-200 bg-white hover:border-fuchsia-300'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              tabUtama === 'mandiri' ? 'bg-fuchsia-600 text-white' : 'bg-fuchsia-100 text-fuchsia-700'
            }`}>
              <SiswaIcon name="pencil" size={22} />
            </span>
            <div className="min-w-0">
              <div className="font-bold text-slate-900">Latihan mandiri</div>
              <div className="text-xs text-slate-500 mt-0.5 leading-snug">
                Susun soal sendiri dari bank — skor ke orang tua
              </div>
            </div>
          </div>
        </button>
      </div>

      {tabUtama === 'mandiri' && siswaId ? (
        <SiswaLatihanMandiri siswaId={siswaId} />
      ) : (
      <>
      {error && <div className="text-sm text-red-600">{error}</div>}
      {list === null && <p className="text-slate-500">Memuat…</p>}
      {list?.length === 0 && (
        <div className="sw-kat-empty">
          <div className="sw-kat-card-icon bg-violet-50 text-violet-700" aria-hidden>
            <SiswaIcon name="target" size={28} />
          </div>
          <p className="sw-kat-empty-title">Belum ada kuis aktif</p>
          <p className="sw-kat-empty-desc">Kuis dari gurumu akan muncul di sini.</p>
        </div>
      )}

      {list && list.length > 0 && (
        <div className="sw-kat-filters">
          <div className="sw-kat-chip-row" role="group" aria-label="Filter status kuis">
            {(Object.keys(FILTER_STATUS_LABEL) as FilterStatusKuis[]).map((key) => {
              const on = filterStatus === key
              return (
                <button
                  key={key}
                  type="button"
                  className={`sw-kat-chip${on ? ' sw-kat-chip--on' : ''}`}
                  onClick={() => setFilterStatus(key)}
                  aria-pressed={on}
                >
                  {FILTER_STATUS_LABEL[key]}
                  <span className="sw-kat-chip-n">{hitungStatus[key]}</span>
                </button>
              )
            })}
          </div>

          {daftarMapel.length > 1 && (
            <div className="sw-kat-chip-row" role="group" aria-label="Filter mata pelajaran">
              <button
                type="button"
                className={`sw-kat-chip sw-kat-chip--mapel${filterMapel === 'semua' ? ' sw-kat-chip--on' : ''}`}
                onClick={() => setFilterMapel('semua')}
              >
                Semua mapel
              </button>
              {daftarMapel.map((m) => (
                <button
                  key={m}
                  type="button"
                  className={`sw-kat-chip sw-kat-chip--mapel${filterMapel === m ? ' sw-kat-chip--on' : ''}`}
                  onClick={() => setFilterMapel(m)}
                >
                  {m}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {list && list.length > 0 && terfilter.length === 0 && (
        <div className="sw-kat-empty">
          <p className="sw-kat-empty-title">Tidak ada kuis untuk filter ini</p>
          <p className="sw-kat-empty-desc">Coba pilih status atau mapel lain.</p>
        </div>
      )}

      {perMapel.map((grup) => {
        const a = aksenMapel(grup.mapel)
        return (
          <section key={grup.mapel} className="sw-kat-section">
            <div className="sw-kat-section-head">
              <span className="sw-kat-section-bar" style={{ background: a.bar }} aria-hidden />
              <h2 className="sw-kat-section-title">{grup.mapel}</h2>
              <span className="sw-kat-section-count">{grup.items.length}</span>
            </div>
            <ul className="sw-kat-grid">
              {grup.items.map((k) => {
                const saved = siswaId ? loadProgress(siswaId, k.id) : null
                const nJawab = saved ? Object.keys(saved.jawaban ?? {}).length : 0
                const sisa = sisaDrafDetik(k.durasiMenit, saved)
                const riwayat = riwayatMap[k.id] ?? []
                const sudahKirim = riwayat.length > 0
                const terakhir = riwayat[0]
                const isLatihan = (k.jenisPenilaian ?? 'latihan') === 'latihan'
                const adaProgresLokal = nJawab > 0 && !sudahKirim
                const am = aksenMapel(k.mapel || grup.mapel)

                return (
                  <li key={k.id} className="sw-kat-card">
                    <span className="sw-kat-card-accent" style={{ background: am.bar }} aria-hidden />
                    <div className="sw-kat-card-top">
                      <div className="min-w-0 flex-1">
                        <h3 className="sw-kat-card-title">{k.judul}</h3>
                        <div className="sw-kat-card-meta">
                          <span>{NAMA_JENIS_PENILAIAN_SISWA[k.jenisPenilaian ?? 'latihan']}</span>
                          <span className="sw-kat-card-meta-dot" aria-hidden />
                          <span>{k.jumlahSoal} soal</span>
                          {k.durasiMenit ? (
                            <>
                              <span className="sw-kat-card-meta-dot" aria-hidden />
                              <span>{k.durasiMenit} menit</span>
                            </>
                          ) : null}
                        </div>
                      </div>
                      <div
                        className="sw-kat-card-icon"
                        style={{ background: am.soft, color: am.bar }}
                        aria-hidden
                      >
                        <SiswaIcon name="target" size={22} />
                      </div>
                    </div>

                    <div className="sw-kat-card-body">
                      {sudahKirim && terakhir && (
                        <div className="sw-kat-card-note sw-kat-card-note--ok">
                          <div className="font-semibold">
                            Selesai {riwayat.length}×
                            {terakhir.totalPoin > 0
                              ? ` · skor ${formatSkor100(terakhir.skorOtomatis, terakhir.totalPoin)}`
                              : ''}
                          </div>
                          <div className="mt-0.5 opacity-80">
                            Percobaan ke-{terakhir.percobaan} · {formatWaktu(terakhir.createdAtMs)}
                          </div>
                        </div>
                      )}

                      {adaProgresLokal && (
                        <div className="sw-kat-card-note sw-kat-card-note--warn">
                          Draf tersimpan · {nJawab} soal terjawab
                          {typeof sisa === 'number' && k.durasiMenit
                            ? sisa <= 0
                              ? ' · waktu habis (jawaban dikirim otomatis saat dibuka)'
                              : ` · sisa ${Math.floor(sisa / 60)}:${String(sisa % 60).padStart(2, '0')}`
                            : ''}
                        </div>
                      )}

                      {!sudahKirim && !adaProgresLokal && (
                        <span className="sw-kat-badge sw-kat-badge--warn">Belum dikerjakan</span>
                      )}
                    </div>

                    <div className="sw-kat-card-actions">
                      {!sudahKirim && (
                        <button
                          type="button"
                          className="sw-btn-primary"
                          onClick={() => (adaProgresLokal ? void lanjutkan(k) : mulaiBaru(k))}
                        >
                          {adaProgresLokal ? 'Lanjutkan' : 'Mulai kerjakan'}
                        </button>
                      )}

                      {sudahKirim && isLatihan && (
                        <button
                          type="button"
                          className="sw-btn-primary"
                          onClick={() => setKonfirmUlangId(k.id)}
                        >
                          Kerjakan lagi
                        </button>
                      )}

                      {sudahKirim && !isLatihan && (
                        <span className="self-center text-xs text-slate-500">
                          Jawaban sudah dikirim
                        </span>
                      )}
                    </div>

                    {konfirmUlangId === k.id && (
                      <div className="sw-kat-confirm">
                        <p className="font-semibold text-slate-800">Mulai dari awal?</p>
                        <p className="mt-1 text-xs text-slate-600">
                          Jawaban lama tetap di riwayat. Percobaan baru ke-
                          {(riwayat[0]?.percobaan ?? 0) + 1}.
                        </p>
                        <div className="sw-kat-confirm-actions">
                          <button
                            type="button"
                            className="sw-btn-primary"
                            onClick={() => {
                              setKonfirmUlangId(null)
                              mulaiBaru(k)
                            }}
                          >
                            Ya, mulai
                          </button>
                          <button
                            type="button"
                            className="sw-btn-ghost"
                            onClick={() => setKonfirmUlangId(null)}
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        )
      })}
      </>
      )}
    </div>
  )
}


function HasilLatihan({
  hasil,
  bolehUlang,
  onKembali,
  onUlang,
}: {
  hasil: HasilKirim
  bolehUlang: boolean
  onKembali: () => void
  onUlang: () => void
}) {
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-sm">
        <div className="text-sm font-medium text-slate-500">Hasil dikirim</div>
        <h2 className="mt-1 text-lg font-bold text-slate-800">{hasil.kuis.judul}</h2>
        <div className="mt-4 text-4xl font-bold text-muh-700">
          {formatSkor100(hasil.skor, hasil.totalPoin)}
          <span className="text-lg font-semibold text-slate-400"> / 100</span>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {hasil.skor} dari {hasil.totalPoin} poin
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Percobaan ke-{hasil.percobaan}
          {hasil.status === 'sebagian_manual' ? ' · sebagian dinilai guru' : ''}
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button type="button" className="lms-btn-secondary text-sm" onClick={onKembali}>
            Kembali ke daftar
          </button>
          {bolehUlang && (
            <button type="button" className="lms-btn-primary text-sm" onClick={onUlang}>
              Kerjakan lagi dari awal
            </button>
          )}
        </div>
        {bolehUlang && (
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Latihan boleh diulang. Setiap pengiriman dihitung sebagai percobaan terpisah.
          </p>
        )}
        {!bolehUlang && (
          <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
            Penilaian ini tidak dapat dikerjakan ulang dari akun siswa.
          </p>
        )}
      </div>
    </div>
  )
}

function KerjakanKuis({
  kuis,
  siswaId,
  dariAwal,
  onSelesai,
  onKirimSukses,
}: {
  kuis: KuisLms
  siswaId: string
  dariAwal: boolean
  onSelesai: () => void
  onKirimSukses: (h: HasilKirim) => void
}) {
  const soalList: SoalKuis[] = useMemo(() => (Array.isArray(kuis.soal) ? kuis.soal : []), [kuis.soal])
  const awalRef = useRef<Progress | null | undefined>(undefined)
  if (awalRef.current === undefined) {
    awalRef.current = dariAwal ? null : loadProgress(siswaId, kuis.id)
  }
  const saved = awalRef.current

  const durasiMenit = kuis.durasiMenit && kuis.durasiMenit > 0 ? kuis.durasiMenit : 0
  const punyaTimer = durasiMenit > 0
  // Timer berbasis tenggat (sama seperti TKA): mulai + durasi. Waktu tetap berjalan saat siswa keluar.
  // `waktuSelesai` kuis mapel sengaja TIDAK dipakai (tidak pernah ditegakkan di kuis mapel) —
  // ANTIREGRESI §Siswa.KuisMapelSeperti TKA.
  const mulaiMs = useRef(tentukanMulai(saved, durasiMenit)).current
  const berakhirMs = punyaTimer ? mulaiMs + durasiMenit * 60_000 : null

  const [idx, setIdx] = useState(() =>
    saved && typeof saved.idx === 'number' ? Math.min(Math.max(0, saved.idx), Math.max(0, soalList.length - 1)) : 0,
  )
  const [jawaban, setJawaban] = useState<Record<string, JawabanSoal>>(() => saved?.jawaban ?? {})
  const [ragu, setRagu] = useState<string[]>(() => (Array.isArray(saved?.ragu) ? (saved!.ragu as string[]) : []))
  const [sekarang, setSekarang] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [galat, setGalat] = useState('')
  const [tinjau, setTinjau] = useState(false)
  const [habisKosong, setHabisKosong] = useState(false)
  const [konfirmKeluar, setKonfirmKeluar] = useState(false)
  const [zoom, setZoom] = useState(() => {
    try {
      const z = Number(localStorage.getItem(ZOOM_KEY))
      return z >= 0.9 && z <= 1.5 ? z : 1
    } catch {
      return 1
    }
  })
  const kirimRef = useRef(false)
  const selesaiRef = useRef(false)
  const autoRef = useRef(false)
  const stateRef = useRef({ jawaban, ragu, idx })
  stateRef.current = { jawaban, ragu, idx }

  const safeIdx = soalList.length ? Math.min(Math.max(0, idx), soalList.length - 1) : 0
  const soal = soalList[safeIdx]
  // Jaga idx tetap dalam rentang (data korup / restore)
  useEffect(() => {
    if (!soalList.length) return
    if (idx < 0 || idx >= soalList.length) setIdx(Math.min(Math.max(0, idx), soalList.length - 1))
  }, [idx, soalList.length])

  const sisaDetik = berakhirMs ? Math.max(0, Math.ceil((berakhirMs - sekarang) / 1000)) : null
  const waktuHabis = sisaDetik !== null && sisaDetik <= 0

  const status = useMemo(() => soalList.map((s) => statusJawab(s, jawaban[s.id])), [soalList, jawaban])
  const nLengkap = status.filter((s) => s === 'lengkap').length
  const nKosong = status.filter((s) => s === 'kosong').length
  const nSebagian = status.length - nLengkap - nKosong
  const adaJawaban = nLengkap + nSebagian > 0

  const flush = useCallback(() => {
    if (selesaiRef.current) return
    const s = stateRef.current
    saveProgress(siswaId, kuis.id, { jawaban: s.jawaban, ragu: s.ragu, idx: s.idx, mulaiMs, updatedAt: Date.now() })
  }, [siswaId, kuis.id, mulaiMs])

  useEffect(() => {
    flush()
  }, [jawaban, ragu, idx, flush])

  useEffect(() => () => flush(), [flush])

  useEffect(() => {
    const t = setInterval(() => setSekarang(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])

  // Tutup tab / refresh: simpan draf dan minta konfirmasi browser (ANTIREGRESI §100).
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      flush()
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [flush])

  useEffect(() => {
    const nav = document.querySelector('.sw-nav') as HTMLElement | null
    const main = document.querySelector('.sw-main') as HTMLElement | null
    if (nav) nav.style.display = 'none'
    if (main) main.classList.add('sw-main--kuis')
    return () => {
      if (nav) nav.style.display = ''
      if (main) main.classList.remove('sw-main--kuis')
    }
  }, [])

  useEffect(() => {
    window.scrollTo({ top: 0 })
  }, [idx])

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (tinjau || konfirmKeluar || habisKosong) return
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(i + 1, soalList.length - 1))
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [soalList.length, tinjau, konfirmKeluar, habisKosong])

  const kirim = useCallback(async () => {
    if (kirimRef.current) return
    kirimRef.current = true
    setBusy(true)
    setGalat('')
    try {
      const fn = httpsCallable(functions, 'nilaiKuisLms')
      const res = await fn({ kuisId: kuis.id, jawaban: stateRef.current.jawaban })
      const data = res.data as {
        skor?: number
        totalPoin?: number
        percobaan?: number
        status?: string
      }
      selesaiRef.current = true
      clearProgress(siswaId, kuis.id)
      onKirimSukses({
        kuis,
        skor: data?.skor ?? 0,
        totalPoin: data?.totalPoin ?? kuis.totalPoin ?? 0,
        percobaan: data?.percobaan ?? 1,
        status: data?.status ?? 'selesai',
      })
    } catch (e: unknown) {
      kirimRef.current = false
      setBusy(false)
      setGalat(e instanceof Error ? e.message : 'Gagal mengirim jawaban. Periksa koneksi lalu coba lagi.')
      // Pada kirim otomatis yang gagal, tampilkan dialog agar siswa bisa mengirim ulang.
      setTinjau(true)
    }
  }, [kuis, siswaId, onKirimSukses])

  // Waktu habis → kirim otomatis sekali. Bila belum ada jawaban sama sekali, tidak ada yang dikirim
  // (hindari percobaan kosong bernilai 0 pada draf lama yang kedaluwarsa).
  useEffect(() => {
    if (!waktuHabis || autoRef.current) return
    autoRef.current = true
    if (adaJawaban) void kirim()
    else setHabisKosong(true)
  }, [waktuHabis, adaJawaban, kirim])

  function keluarTanpaKirim() {
    selesaiRef.current = true
    clearProgress(siswaId, kuis.id)
    onSelesai()
  }

  function setZoomSimpan(z: number) {
    const v = Math.min(1.5, Math.max(0.9, Math.round(z * 100) / 100))
    setZoom(v)
    try {
      localStorage.setItem(ZOOM_KEY, String(v))
    } catch {
      /* abaikan */
    }
  }

  function toggleRagu(id: string) {
    setRagu((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]))
  }

  if (!soal) {
    return (
      <div className="p-6 text-center text-slate-500">
        Tidak ada soal di kuis ini.
        <div className="mt-4">
          <button type="button" className="lms-btn-secondary text-sm" onClick={onSelesai}>
            Kembali
          </button>
        </div>
      </div>
    )
  }

  const menit = sisaDetik !== null ? Math.floor(sisaDetik / 60) : 0
  const detik = sisaDetik !== null ? sisaDetik % 60 : 0
  const terakhir = safeIdx === soalList.length - 1
  const pisah = punyaStimulus(soal)
  const persen = soalList.length ? Math.round((nLengkap / soalList.length) * 100) : 0
  const kirimSekali = (kuis.jenisPenilaian ?? 'latihan') !== 'latihan'

  return (
    <div className="sw-kuis-kerja tka-kerja" style={{ ['--tka-zoom' as string]: String(zoom) }}>
      <header className="sw-kuis-kerja-head tka-kepala">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-800">{kuis.judul}</div>
          <div className="text-xs text-slate-500">
            Soal {safeIdx + 1} dari {soalList.length}
            <span className="ml-2 font-medium text-emerald-600">· Tersimpan otomatis</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="tka-zoom" role="group" aria-label="Ukuran huruf">
            <button type="button" onClick={() => setZoomSimpan(zoom - 0.1)} disabled={zoom <= 0.9} aria-label="Perkecil huruf">
              A−
            </button>
            <button type="button" onClick={() => setZoomSimpan(zoom + 0.1)} disabled={zoom >= 1.5} aria-label="Perbesar huruf">
              A+
            </button>
          </div>
          {sisaDetik !== null && (
            <div className={`tka-timer ${sisaDetik < 60 ? 'tka-timer--habis' : sisaDetik < 300 ? 'tka-timer--hampir' : ''}`}>
              {String(menit).padStart(2, '0')}:{String(detik).padStart(2, '0')}
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              flush()
              setKonfirmKeluar(true)
            }}
            className="sw-kuis-keluar"
          >
            Keluar
          </button>
        </div>
        <div className="tka-progres" role="progressbar" aria-valuenow={persen} aria-valuemin={0} aria-valuemax={100} aria-label="Soal terjawab">
          <div className="tka-progres-isi" style={{ width: `${persen}%` }} />
        </div>
      </header>

      <div className="tka-badan">
        <aside className="sw-kuis-nav tka-nav" aria-label="Navigasi soal">
          <div className="mb-2 text-xs font-semibold text-slate-500">
            {nLengkap}/{soalList.length} terjawab
          </div>
          <div className="sw-kuis-nav-grid">
            {soalList.map((s, i) => {
              const st = status[i]
              const kls = [
                'sw-kuis-nav-btn',
                i === safeIdx ? 'sw-kuis-nav-btn--aktif' : st === 'lengkap' ? 'sw-kuis-nav-btn--jawab' : '',
                st === 'sebagian' && i !== safeIdx ? 'tka-nav--sebagian' : '',
                ragu.includes(s.id) ? 'tka-nav--ragu' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <button
                  key={s.id}
                  type="button"
                  className={kls}
                  onClick={() => setIdx(i)}
                  aria-label={`Soal ${i + 1}${ragu.includes(s.id) ? ', ragu-ragu' : ''}`}
                >
                  {i + 1}
                </button>
              )
            })}
          </div>
          <div className="sw-kuis-nav-legend">
            <span>
              <i className="sw-kuis-dot sw-kuis-dot--aktif" /> Sekarang
            </span>
            <span>
              <i className="sw-kuis-dot sw-kuis-dot--jawab" /> Terjawab
            </span>
            <span>
              <i className="sw-kuis-dot tka-dot--sebagian" /> Sebagian
            </span>
            <span>
              <i className="sw-kuis-dot tka-dot--ragu" /> Ragu-ragu
            </span>
          </div>
        </aside>

        <div className={`tka-isi ${pisah ? 'tka-isi--dua' : ''}`}>
          {pisah && <StimulusSoal soal={soal} className="tka-stimulus" />}
          <div className="tka-soal min-w-0">
            {soal.id ? (
              <SoalErrorBoundary key={soal.id}>
                <SoalTampil
                  soal={soal}
                  nomor={safeIdx + 1}
                  jawaban={jawaban[soal.id]}
                  onJawab={(j) => setJawaban((prev) => ({ ...prev, [soal.id]: j }))}
                  seed={`${siswaId}:${kuis.id}`}
                  tanpaStimulus={pisah}
                />
              </SoalErrorBoundary>
            ) : (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                Soal nomor {safeIdx + 1} tidak tersedia. Coba nomor lain.
              </div>
            )}
          </div>
        </div>
      </div>

      {galat && !tinjau && (
        <div className="tka-galat" role="alert">
          {galat}
        </div>
      )}

      <footer className="sw-kuis-kerja-foot tka-kaki">
        <button type="button" disabled={safeIdx === 0} onClick={() => setIdx((i) => i - 1)} className="lms-btn-secondary text-sm">
          ← Sebelumnya
        </button>
        <button
          type="button"
          onClick={() => toggleRagu(soal.id)}
          className={`tka-ragu ${ragu.includes(soal.id) ? 'tka-ragu--aktif' : ''}`}
          aria-pressed={ragu.includes(soal.id)}
        >
          ⚑ Ragu-ragu
        </button>
        {terakhir ? (
          <button type="button" onClick={() => setTinjau(true)} className="lms-btn-primary text-sm" disabled={busy}>
            Tinjau &amp; Kirim
          </button>
        ) : (
          <button type="button" onClick={() => setIdx((i) => i + 1)} className="lms-btn-primary text-sm">
            Berikutnya →
          </button>
        )}
      </footer>

      {!terakhir && (
        <div className="tka-tinjau-link">
          <button type="button" onClick={() => setTinjau(true)} className="text-xs font-semibold text-muh-600 hover:underline">
            Tinjau semua jawaban
          </button>
        </div>
      )}

      {tinjau && (
        <div className="tka-overlay" role="dialog" aria-modal="true" aria-label="Tinjau jawaban">
          <div className="tka-dialog tka-dialog--lebar">
            <h2 className="tka-dialog-judul">Tinjau sebelum kirim</h2>
            <div className="tka-ringkas">
              <div>
                <b>{nLengkap}</b>
                <span>terjawab</span>
              </div>
              <div>
                <b>{nSebagian}</b>
                <span>sebagian</span>
              </div>
              <div>
                <b>{nKosong}</b>
                <span>kosong</span>
              </div>
              <div>
                <b>{ragu.length}</b>
                <span>ragu-ragu</span>
              </div>
            </div>
            {nKosong > 0 || nSebagian > 0 || ragu.length > 0 ? (
              <div className="tka-perhatian">
                <p className="text-xs text-slate-600">Ketuk nomor untuk kembali ke soal yang perlu diperiksa:</p>
                <div className="tka-perhatian-grid">
                  {soalList.map((s, i) =>
                    status[i] !== 'lengkap' || ragu.includes(s.id) ? (
                      <button
                        key={s.id}
                        type="button"
                        className={`sw-kuis-nav-btn ${
                          status[i] === 'kosong' ? '' : status[i] === 'sebagian' ? 'tka-nav--sebagian' : 'sw-kuis-nav-btn--jawab'
                        } ${ragu.includes(s.id) ? 'tka-nav--ragu' : ''}`}
                        onClick={() => {
                          setIdx(i)
                          setTinjau(false)
                        }}
                      >
                        {i + 1}
                      </button>
                    ) : null,
                  )}
                </div>
              </div>
            ) : (
              <p className="text-sm text-emerald-700">Semua soal sudah terjawab.</p>
            )}
            {kirimSekali && (
              <p className="text-xs text-slate-600">Penilaian ini tidak dapat diubah atau diulang setelah dikirim.</p>
            )}
            {waktuHabis && <p className="text-sm font-semibold text-red-600">Waktu habis — jawaban dikirim otomatis.</p>}
            {galat && <p className="text-sm text-red-600">{galat}</p>}
            <div className="tka-dialog-aksi">
              <button type="button" className="lms-btn-secondary text-sm" onClick={() => setTinjau(false)} disabled={busy || waktuHabis}>
                Kembali mengerjakan
              </button>
              <button type="button" className="lms-btn-primary text-sm" onClick={() => void kirim()} disabled={busy}>
                {busy ? 'Mengirim…' : 'Kirim jawaban'}
              </button>
            </div>
          </div>
        </div>
      )}

      {waktuHabis && !tinjau && busy && (
        <div className="tka-overlay" role="alert">
          <div className="tka-dialog">
            <h2 className="tka-dialog-judul">Waktu habis</h2>
            <p className="tka-dialog-isi">Jawabanmu sedang dikirim…</p>
          </div>
        </div>
      )}

      {habisKosong && (
        <div className="tka-overlay" role="alertdialog" aria-modal="true">
          <div className="tka-dialog">
            <h2 className="tka-dialog-judul">Waktu habis</h2>
            <p className="tka-dialog-isi">Waktu pengerjaan sudah berakhir dan belum ada jawaban yang tersimpan, jadi tidak ada yang dikirim.</p>
            <div className="tka-dialog-aksi">
              <button type="button" className="lms-btn-primary text-sm" onClick={keluarTanpaKirim}>
                Kembali
              </button>
            </div>
          </div>
        </div>
      )}

      {konfirmKeluar && (
        <div className="tka-overlay" role="dialog" aria-modal="true">
          <div className="tka-dialog">
            <h2 className="tka-dialog-judul">Keluar dari kuis?</h2>
            <p className="tka-dialog-isi">
              Jawabanmu tersimpan di perangkat ini dan bisa dilanjutkan.
              {punyaTimer ? (
                <>
                  {' '}
                  <b>Waktu tetap berjalan</b> selama kamu keluar.
                </>
              ) : null}
            </p>
            <div className="tka-dialog-aksi">
              <button type="button" className="lms-btn-secondary text-sm" onClick={() => setKonfirmKeluar(false)}>
                Lanjut mengerjakan
              </button>
              <button
                type="button"
                className="lms-btn-primary text-sm"
                onClick={() => {
                  flush()
                  setKonfirmKeluar(false)
                  onSelesai()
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
