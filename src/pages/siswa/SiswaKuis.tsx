import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { collection, doc, getDoc, query, where, getDocs } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../../lib/firebase'
import { useSiswa } from '../../context/SiswaContext'
import type { KuisLms, SoalKuis } from '../../types/kuis'
import { adalahMapelTka } from '../../lib/tkaAkses'
import { NAMA_JENIS_PENILAIAN_SISWA } from '../../types/kuis'
import type { JawabanSoal } from '../../types/soal'
import SoalTampil from '../../components/soal/SoalTampil'
import SoalErrorBoundary from '../../components/SoalErrorBoundary'
import SiswaIcon from './SiswaIcon'
import SiswaLatihanMandiri from './SiswaLatihanMandiri'
import { aksenMapel } from '../../lib/uiAksen'
import '../../styles/soal.css'

const PROGRESS_PREFIX = 'lms_kuis_progress_v2_'

type Progress = {
  jawaban: Record<string, JawabanSoal>
  idx: number
  sisaDetik?: number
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
      setList(kuisList)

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
                const sisa = saved?.sisaDetik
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
                            ? ` · sisa ${Math.floor(sisa / 60)}:${String(sisa % 60).padStart(2, '0')}`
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
  const awalRef = useRef<Progress | null | undefined>(undefined)
  if (awalRef.current === undefined) {
    awalRef.current = dariAwal ? null : loadProgress(siswaId, kuis.id)
  }
  const saved = awalRef.current

  const [idx, setIdx] = useState(() => {
    if (saved && typeof saved.idx === 'number') {
      return Math.min(Math.max(0, saved.idx), Math.max(0, (kuis.soal?.length ?? 1) - 1))
    }
    return 0
  })
  const [jawaban, setJawaban] = useState<Record<string, JawabanSoal>>(() => saved?.jawaban ?? {})
  const [busy, setBusy] = useState(false)
  const [sisaDetik, setSisaDetik] = useState(() => {
    if (saved && typeof saved.sisaDetik === 'number' && saved.sisaDetik >= 0) return saved.sisaDetik
    return (kuis.durasiMenit ?? 0) * 60
  })
  const [confirmKeluar, setConfirmKeluar] = useState(false)

  // Tutup tab / refresh: minta konfirmasi browser (ANTIREGRESI §100)
  useEffect(() => {
    const pesan = 'Kamu masih mengerjakan kuis. Progress draf tersimpan di perangkat ini.'
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = pesan
      return pesan
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  const stateRef = useRef({ jawaban, idx, sisaDetik })
  stateRef.current = { jawaban, idx, sisaDetik }

  const soalList: SoalKuis[] = Array.isArray(kuis.soal) ? kuis.soal : []
  const safeIdx = soalList.length ? Math.min(Math.max(0, idx), soalList.length - 1) : 0
  const soal = soalList[safeIdx]
  // Jaga idx tetap dalam rentang (data korup / restore)
  useEffect(() => {
    if (!soalList.length) return
    if (idx < 0 || idx >= soalList.length) setIdx(Math.min(Math.max(0, idx), soalList.length - 1))
  }, [idx, soalList.length])
  const seed = `${siswaId}:${kuis.id}`
  const punyaTimer = !!(kuis.durasiMenit && kuis.durasiMenit > 0)

  const sudahJawab = useCallback(
    (id: string) => {
      const v = jawaban[id]
      if (v == null || v === '') return false
      if (Array.isArray(v) && v.length === 0) return false
      if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) return false
      return true
    },
    [jawaban],
  )

  function flushProgress() {
    const s = stateRef.current
    saveProgress(siswaId, kuis.id, {
      jawaban: s.jawaban,
      idx: s.idx,
      sisaDetik: punyaTimer ? s.sisaDetik : undefined,
      updatedAt: Date.now(),
    })
  }

  useEffect(() => {
    saveProgress(siswaId, kuis.id, {
      jawaban,
      idx,
      sisaDetik: punyaTimer ? sisaDetik : undefined,
      updatedAt: Date.now(),
    })
  }, [jawaban, idx, sisaDetik, siswaId, kuis.id, punyaTimer])

  useEffect(() => {
    return () => {
      flushProgress()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siswaId, kuis.id])

  useEffect(() => {
    if (!punyaTimer) return
    const t = setInterval(() => setSisaDetik((s) => Math.max(0, s - 1)), 1000)
    return () => clearInterval(t)
  }, [punyaTimer])

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      flushProgress()
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siswaId, kuis.id])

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

  const menit = Math.floor(sisaDetik / 60)
  const detik = sisaDetik % 60
  const waktuHabis = punyaTimer && sisaDetik <= 0

  async function kirim() {
    if (waktuHabis && Object.keys(jawaban).length === 0) return
    setBusy(true)
    try {
      const fn = httpsCallable(functions, 'nilaiKuisLms')
      const res = await fn({ kuisId: kuis.id, jawaban })
      const data = res.data as {
        skor?: number
        totalPoin?: number
        percobaan?: number
        status?: string
      }
      clearProgress(siswaId, kuis.id)
      onKirimSukses({
        kuis,
        skor: data?.skor ?? 0,
        totalPoin: data?.totalPoin ?? kuis.totalPoin ?? 0,
        percobaan: data?.percobaan ?? 1,
        status: data?.status ?? 'selesai',
      })
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Gagal mengirim jawaban.'
      alert(msg)
    } finally {
      setBusy(false)
    }
  }

  function mintaKeluar() {
    flushProgress()
    setConfirmKeluar(true)
  }

  function konfirmasiKeluar() {
    flushProgress()
    setConfirmKeluar(false)
    onSelesai()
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

  return (
    <div className="sw-kuis-kerja">
      <header className="sw-kuis-kerja-head">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-800">{kuis.judul}</div>
          <div className="text-xs text-slate-500">
            Soal {idx + 1} dari {soalList.length}
            <span className="ml-2 font-medium text-emerald-600">· Progres tersimpan</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          {punyaTimer ? (
            <div
              className={`rounded-full px-3 py-1 font-mono text-sm font-semibold ${
                sisaDetik < 60 ? 'bg-red-100 text-red-700' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {String(menit).padStart(2, '0')}:{String(detik).padStart(2, '0')}
            </div>
          ) : null}
          <button type="button" onClick={mintaKeluar} className="sw-kuis-keluar">
            Keluar
          </button>
        </div>
      </header>

      <div className="sw-kuis-kerja-body">
        <aside className="sw-kuis-nav" aria-label="Navigasi soal">
          <div className="mb-2 text-xs font-semibold text-slate-500">Navigasi soal</div>
          <div className="sw-kuis-nav-grid">
            {soalList.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setIdx(i)}
                className={
                  i === idx
                    ? 'sw-kuis-nav-btn sw-kuis-nav-btn--aktif'
                    : sudahJawab(s.id)
                      ? 'sw-kuis-nav-btn sw-kuis-nav-btn--jawab'
                      : 'sw-kuis-nav-btn'
                }
              >
                {i + 1}
              </button>
            ))}
          </div>
          <div className="sw-kuis-nav-legend">
            <span>
              <i className="sw-kuis-dot sw-kuis-dot--aktif" /> Sedang dikerjakan
            </span>
            <span>
              <i className="sw-kuis-dot sw-kuis-dot--jawab" /> Sudah dijawab
            </span>
          </div>
        </aside>

        <div className="sw-kuis-soal min-w-0">
          {soal && soal.id ? (
            <SoalErrorBoundary key={soal.id}>
              <SoalTampil
                soal={soal}
                nomor={idx + 1}
                jawaban={jawaban[soal.id]}
                onJawab={(j) => setJawaban((prev) => ({ ...prev, [soal.id]: j }))}
                seed={seed}
              />
            </SoalErrorBoundary>
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              Soal nomor {idx + 1} tidak tersedia. Coba nomor lain.
            </div>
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
            disabled={busy || (!!waktuHabis && Object.keys(jawaban).length === 0)}
            onClick={() => void kirim()}
            className="lms-btn-primary text-sm"
          >
            {busy ? 'Mengirim…' : waktuHabis ? 'Waktu habis · Kirim' : 'Selesai & Kirim'}
          </button>
        )}
      </footer>

      {confirmKeluar && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm space-y-3 rounded-2xl bg-white p-5 shadow-xl">
            <h2 className="text-base font-bold text-slate-800">Keluar dari kuis?</h2>
            <p className="text-sm text-slate-600">
              Jawaban dan sisa waktu disimpan di perangkat ini. Saat kamu kembali, pengerjaan dilanjutkan
              dari soal dan timer terakhir (selama belum dikirim).
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" className="lms-btn-secondary text-sm" onClick={() => setConfirmKeluar(false)}>
                Lanjut mengerjakan
              </button>
              <button type="button" className="lms-btn-primary text-sm" onClick={konfirmasiKeluar}>
                Keluar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
