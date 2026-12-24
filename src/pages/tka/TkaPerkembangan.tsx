/**
 * Grafik perkembangan Try Out TKA (I–III) untuk guru/wali kelas.
 * BI & Matematika (IPA tidak digabung — hanya ada di tahap II).
 * Filter: nilai mapel | per dimensi/materi.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { bangunRekapTka } from '../../lib/rekapTka'
import {
  LABEL_MAPEL_TKA,
  MATERI_TKA,
  bolehAksesTkaStaf,
  kelasRekapTkaBolehDilihat,
} from '../../lib/tkaAkses'
import type { BarisRekapTka } from '../../types/rekapTka'
import type { TahapTryOutTka } from '../../types/kuis'
import '../../styles/tka.css'

const TAHAP_PROGRES: TahapTryOutTka[] = ['I', 'II', 'III']
const MAPEL_PROGRES = ['TKA Bahasa Indonesia', 'TKA Matematika'] as const
type MapelProgres = (typeof MAPEL_PROGRES)[number]

const WARNA: Record<string, string> = {
  'TKA Bahasa Indonesia': '#1d4ed8',
  'TKA Matematika': '#0f766e',
  dim0: '#7c3aed',
  dim1: '#db2777',
  dim2: '#ea580c',
  dim3: '#0891b2',
  dim4: '#4f46e5',
  dim5: '#65a30d',
}

type ModeGrafik = 'nilai' | 'dimensi'
type FilterMapel = 'semua' | MapelProgres

type Titik = { tahap: TahapTryOutTka; y: number | null }
type Seri = { id: string; label: string; color: string; points: Titik[] }

function nilaiMapelBaris(r: BarisRekapTka | undefined, mapel: MapelProgres): number | null {
  if (!r) return null
  const sel = r.perMapel[mapel]
  if (!sel || sel.nilai == null || Number.isNaN(Number(sel.nilai))) return null
  return Number(sel.nilai)
}

function nilaiDimensiBaris(
  r: BarisRekapTka | undefined,
  mapel: MapelProgres,
  dimNama: string,
): number | null {
  if (!r) return null
  const arr = r.perMapel[mapel]?.sebaran?.materi
  if (!arr?.length) return null
  const hit = arr.find((b) => b.nama === dimNama || b.key === dimNama)
  if (!hit || hit.persen == null || Number.isNaN(Number(hit.persen))) return null
  return Number(hit.persen)
}

function kumpulkanDimensi(
  byTahap: Partial<Record<TahapTryOutTka, BarisRekapTka>>,
  mapel: MapelProgres,
): string[] {
  const set = new Set<string>()
  for (const st of TAHAP_PROGRES) {
    const arr = byTahap[st]?.perMapel[mapel]?.sebaran?.materi
    if (!arr) continue
    for (const b of arr) {
      if (b.nama) set.add(b.nama)
    }
  }
  const kanon = MATERI_TKA[mapel] || []
  const ordered = [...kanon.filter((n) => set.has(n)), ...[...set].filter((n) => !kanon.includes(n))]
  return ordered
}

function ChartSvg({
  series,
  stages,
}: {
  series: Seri[]
  stages: TahapTryOutTka[]
}) {
  const [tip, setTip] = useState<{ x: number; y: number; html: string } | null>(null)
  const W = 640
  const H = 240
  const pad = { t: 18, r: 16, b: 36, l: 40 }
  const iw = W - pad.l - pad.r
  const ih = H - pad.t - pad.b
  const xAt = (i: number) => pad.l + (stages.length <= 1 ? iw / 2 : (i / (stages.length - 1)) * iw)
  const yAt = (v: number) => pad.t + ih - (Math.max(0, Math.min(100, v)) / 100) * ih

  return (
    <div className="tka-prog-chart-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Grafik perkembangan Try Out" className="tka-prog-svg">
        {[0, 25, 50, 75, 100].map((v) => {
          const y = yAt(v)
          return (
            <g key={v}>
              <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="#e2e8f0" strokeWidth={1} />
              <text x={pad.l - 8} y={y + 3} textAnchor="end" fontSize={10} fill="#94a3b8">
                {v}
              </text>
            </g>
          )
        })}
        {stages.map((st, i) => (
          <text
            key={st}
            x={xAt(i)}
            y={H - 12}
            textAnchor="middle"
            fontSize={11}
            fontWeight={700}
            fill="#64748b"
          >
            TO {st}
          </text>
        ))}
        {series.map((s) => {
          const pts = stages.map((st, i) => {
            const p = s.points.find((x) => x.tahap === st)
            const y = p && p.y != null && !Number.isNaN(p.y) ? p.y : null
            return { i, st, y }
          })
          const segs: string[] = []
          let d = ''
          let started = false
          for (const p of pts) {
            if (p.y == null) {
              started = false
              continue
            }
            d += `${started ? 'L' : 'M'}${xAt(p.i)},${yAt(p.y)} `
            started = true
          }
          if (d.trim()) segs.push(d.trim())
          return (
            <g key={s.id}>
              {segs.map((pathD, idx) => (
                <path
                  key={idx}
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {pts.map((p) =>
                p.y == null ? null : (
                  <circle
                    key={p.st}
                    cx={xAt(p.i)}
                    cy={yAt(p.y)}
                    r={5}
                    fill="#fff"
                    stroke={s.color}
                    strokeWidth={2.5}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={(ev) => {
                      const rect = (ev.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect()
                      const cr = ev.currentTarget.getBoundingClientRect()
                      setTip({
                        x: cr.left - rect.left + cr.width / 2,
                        y: cr.top - rect.top,
                        html: `${s.label} · TO ${p.st}: ${p.y! % 1 ? p.y!.toFixed(1) : p.y}`,
                      })
                    }}
                    onMouseLeave={() => setTip(null)}
                  />
                ),
              )}
            </g>
          )
        })}
      </svg>
      {tip ? (
        <div
          className="tka-prog-tip is-on"
          style={{ left: tip.x, top: tip.y }}
          role="tooltip"
        >
          {tip.html}
        </div>
      ) : null}
    </div>
  )
}

export default function TkaPerkembangan() {
  const { user, profil } = useAuth()
  const boleh = bolehAksesTkaStaf(user, profil)
  const kelasIzin = useMemo(() => kelasRekapTkaBolehDilihat(user, profil), [user, profil])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** tahap → baris rekap seluruh siswa izin */
  const [dataTahap, setDataTahap] = useState<Partial<Record<TahapTryOutTka, BarisRekapTka[]>>>({})
  const [kelasFilter, setKelasFilter] = useState<string>('semua')
  const [siswaId, setSiswaId] = useState<string>('')
  const [mode, setMode] = useState<ModeGrafik>('nilai')
  const [mapelFilter, setMapelFilter] = useState<FilterMapel>('semua')
  const [dimOn, setDimOn] = useState<Record<string, boolean>>({})

  const muat = useCallback(async () => {
    if (!boleh || kelasIzin.length === 0) return
    setLoading(true)
    setError(null)
    try {
      const next: Partial<Record<TahapTryOutTka, BarisRekapTka[]>> = {}
      await Promise.all(
        TAHAP_PROGRES.map(async (tahap) => {
          const { baris } = await bangunRekapTka({ tahap, kelasList: kelasIzin })
          next[tahap] = baris
        }),
      )
      setDataTahap(next)
    } catch (e) {
      console.error(e)
      setError(e instanceof Error ? e.message : 'Gagal memuat rekap')
    } finally {
      setLoading(false)
    }
  }, [boleh, kelasIzin])

  useEffect(() => {
    void muat()
  }, [muat])

  /** Roster unik dari tahap I (fallback gabungan). */
  const roster = useMemo(() => {
    const map = new Map<string, { siswaId: string; siswaNama: string; kelas: string }>()
    for (const st of TAHAP_PROGRES) {
      for (const r of dataTahap[st] || []) {
        if (!map.has(r.siswaId)) {
          map.set(r.siswaId, { siswaId: r.siswaId, siswaNama: r.siswaNama, kelas: r.kelas })
        }
      }
    }
    let list = [...map.values()]
    if (kelasFilter !== 'semua') {
      list = list.filter((s) => String(s.kelas).toUpperCase() === kelasFilter.toUpperCase())
    }
    list.sort(
      (a, b) =>
        a.kelas.localeCompare(b.kelas) || a.siswaNama.localeCompare(b.siswaNama, 'id'),
    )
    return list
  }, [dataTahap, kelasFilter])

  useEffect(() => {
    if (!roster.length) {
      setSiswaId('')
      return
    }
    if (!siswaId || !roster.some((s) => s.siswaId === siswaId)) {
      setSiswaId(roster[0].siswaId)
    }
  }, [roster, siswaId])

  const byTahapSiswa = useMemo(() => {
    const out: Partial<Record<TahapTryOutTka, BarisRekapTka>> = {}
    if (!siswaId) return out
    for (const st of TAHAP_PROGRES) {
      const hit = (dataTahap[st] || []).find((r) => r.siswaId === siswaId)
      if (hit) out[st] = hit
    }
    return out
  }, [dataTahap, siswaId])

  const mapelDimensi: MapelProgres =
    mapelFilter === 'semua' ? 'TKA Bahasa Indonesia' : mapelFilter

  const daftarDimensi = useMemo(() => {
    if (mode !== 'dimensi') return []
    return kumpulkanDimensi(byTahapSiswa, mapelDimensi)
  }, [mode, byTahapSiswa, mapelDimensi])

  useEffect(() => {
    if (mode !== 'dimensi') return
    setDimOn((prev) => {
      const next = { ...prev }
      for (const d of daftarDimensi) {
        if (next[d] === undefined) next[d] = true
      }
      return next
    })
  }, [daftarDimensi, mode])

  const series: Seri[] = useMemo(() => {
    if (!siswaId) return []
    if (mode === 'nilai') {
      const mapels: MapelProgres[] =
        mapelFilter === 'semua' ? [...MAPEL_PROGRES] : [mapelFilter]
      return mapels.map((m) => ({
        id: m,
        label: LABEL_MAPEL_TKA[m] || m,
        color: WARNA[m] || '#64748b',
        points: TAHAP_PROGRES.map((st) => ({
          tahap: st,
          y: nilaiMapelBaris(byTahapSiswa[st], m),
        })),
      }))
    }
    // dimensi
    return daftarDimensi
      .filter((d) => dimOn[d] !== false)
      .map((d, i) => ({
        id: `dim-${i}-${d}`,
        label: d,
        color: WARNA[`dim${i % 6}`] || '#64748b',
        points: TAHAP_PROGRES.map((st) => ({
          tahap: st,
          y: nilaiDimensiBaris(byTahapSiswa[st], mapelDimensi, d),
        })),
      }))
  }, [siswaId, mode, mapelFilter, byTahapSiswa, daftarDimensi, dimOn, mapelDimensi])

  if (!boleh) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Akses TKA terbatas</p>
        <p className="mt-1 text-sm text-slate-600">
          Menu ini hanya untuk wali kelas 6A/6B atau akun uji sistem.
        </p>
      </div>
    )
  }

  const siswaAktif = roster.find((s) => s.siswaId === siswaId)

  return (
    <div className="tka-dash space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            <Link to="/tka" className="hover:text-muh-700">
              TKA
            </Link>
            <span className="mx-1.5 text-slate-300">/</span>
            Perkembangan
          </p>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Perkembangan Try Out
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Tren nilai BI &amp; Matematika pada Try Out I–III per siswa. Saring per mapel atau per
            dimensi/materi untuk bimbingan yang lebih teliti. IPA tidak digabung (hanya tahap II).
          </p>
        </div>
        <button
          type="button"
          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          onClick={() => void muat()}
          disabled={loading}
        >
          {loading ? 'Memuat…' : 'Muat ulang'}
        </button>
      </div>

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      <div className="tka-prog-panel space-y-4">
        <div className="flex flex-wrap gap-3">
          <label className="flex flex-col gap-1 text-xs font-bold uppercase tracking-wide text-slate-500">
            Kelas
            <select
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800"
              value={kelasFilter}
              onChange={(e) => setKelasFilter(e.target.value)}
            >
              <option value="semua">Semua ({kelasIzin.join(', ')})</option>
              {kelasIzin.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-bold uppercase tracking-wide text-slate-500">
            Siswa
            <select
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-800"
              value={siswaId}
              onChange={(e) => setSiswaId(e.target.value)}
              disabled={!roster.length}
            >
              {!roster.length ? (
                <option value="">— tidak ada data —</option>
              ) : (
                roster.map((s) => (
                  <option key={s.siswaId} value={s.siswaId}>
                    {s.kelas} · {s.siswaNama}
                  </option>
                ))
              )}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <div className="tka-prog-group" role="group" aria-label="Mode">
            <span className="tka-prog-group-lbl">Tampilan</span>
            <button
              type="button"
              className={`tka-prog-chip${mode === 'nilai' ? ' is-on' : ''}`}
              onClick={() => {
                setMode('nilai')
                setDimOn({})
              }}
            >
              Nilai mapel
            </button>
            <button
              type="button"
              className={`tka-prog-chip${mode === 'dimensi' ? ' is-on' : ''}`}
              onClick={() => {
                setMode('dimensi')
                if (mapelFilter === 'semua') setMapelFilter('TKA Bahasa Indonesia')
                setDimOn({})
              }}
            >
              Per dimensi
            </button>
          </div>
          <div className="tka-prog-group" role="group" aria-label="Mapel">
            <span className="tka-prog-group-lbl">Mapel</span>
            {(
              [
                ['semua', 'Semua'],
                ['TKA Bahasa Indonesia', 'Bahasa Indonesia'],
                ['TKA Matematika', 'Matematika'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`tka-prog-chip${mapelFilter === val ? ' is-on' : ''}${
                  val === 'TKA Bahasa Indonesia' ? ' tka-prog-chip--bi' : ''
                }${val === 'TKA Matematika' ? ' tka-prog-chip--mtk' : ''}`}
                onClick={() => {
                  setMapelFilter(val)
                  setDimOn({})
                }}
                disabled={mode === 'dimensi' && val === 'semua'}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {mode === 'dimensi' ? (
          <div className="flex flex-wrap gap-2">
            {!daftarDimensi.length ? (
              <p className="text-sm text-slate-500">
                Sebaran dimensi belum ada untuk siswa/mapel ini. Pastikan kuis LMS punya{' '}
                <code className="text-xs">tipeMateri</code> atau sebaran import, lalu muat ulang.
              </p>
            ) : (
              daftarDimensi.map((d) => (
                <label
                  key={d}
                  className={`tka-prog-dim${dimOn[d] === false ? ' is-off' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={dimOn[d] !== false}
                    onChange={(e) => setDimOn((prev) => ({ ...prev, [d]: e.target.checked }))}
                  />
                  {d}
                </label>
              ))
            )}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-slate-500">Memuat rekap tahap I–III…</p>
        ) : !siswaId ? (
          <p className="text-sm text-slate-500">Pilih siswa untuk melihat grafik.</p>
        ) : !series.length ? (
          <p className="text-sm text-slate-500">Tidak ada data untuk filter ini.</p>
        ) : (
          <>
            {siswaAktif ? (
              <p className="text-sm font-semibold text-slate-700">
                {siswaAktif.siswaNama}{' '}
                <span className="font-medium text-slate-500">· {siswaAktif.kelas}</span>
              </p>
            ) : null}
            <ChartSvg series={series} stages={TAHAP_PROGRES} />
            <div className="tka-prog-legend">
              {series.map((s) => (
                <span key={s.id} className="tka-prog-leg" style={{ color: s.color }}>
                  <span className="tka-prog-swatch" />
                  {s.label}
                </span>
              ))}
            </div>
            <div className="overflow-x-auto">
              <table className="tka-prog-table">
                <thead>
                  <tr>
                    <th>Seri</th>
                    {TAHAP_PROGRES.map((st) => (
                      <th key={st}>TO {st}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {series.map((s) => (
                    <tr key={s.id}>
                      <td>{s.label}</td>
                      {TAHAP_PROGRES.map((st) => {
                        const p = s.points.find((x) => x.tahap === st)
                        if (p?.y == null) return <td key={st} className="na">—</td>
                        const v = p.y
                        return <td key={st}>{v % 1 ? v.toFixed(1) : v}</td>
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        <p className="text-[12px] leading-relaxed text-slate-500">
          Data dari rekap LMS (otomatis kuis + manual/import). Titik tanpa nilai tidak dihubungkan.
          Untuk portal orang tua, grafik yang sama memakai snapshot yang sudah dipublikasikan.
        </p>
      </div>
    </div>
  )
}
