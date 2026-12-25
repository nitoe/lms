/**
 * Bilah filter semester/tahun ajaran untuk daftar kuis & tugas.
 * Default: periode aktif sekolah. Opsi: semua, tanpa periode, pilih ganjil/genap tahun aktif.
 */
import { useEffect, useState } from 'react'
import { ambilPeriodeAktif, daftarPeriodeAkademik } from '../lib/periodeAkademik'
import type { FilterPeriodeOpsi } from '../lib/filterPeriode'
import type { PeriodeAkademik, PeriodeAktif, Semester } from '../types/periodeAkademik'
import { labelPeriode, labelSemester } from '../types/periodeAkademik'

type Props = {
  value: FilterPeriodeOpsi | null
  onChange: (v: FilterPeriodeOpsi) => void
  /** Teks ringkas di kanan (mis. "12 ditampilkan · 5 disembunyikan") */
  ringkasan?: string | null
  className?: string
}

export function PeriodeFilterBar({ value, onChange, ringkasan, className }: Props) {
  const [aktif, setAktif] = useState<PeriodeAktif | null>(null)
  const [daftar, setDaftar] = useState<PeriodeAkademik[]>([])

  useEffect(() => {
    let cancel = false
    ;(async () => {
      const [a, d] = await Promise.all([ambilPeriodeAktif(), daftarPeriodeAkademik()])
      if (cancel) return
      setAktif(a)
      setDaftar(d)
      // Default value bila belum diset parent
      if (!value) {
        onChange({ mode: 'aktif', tahunAjaran: a.tahunAjaran, semester: a.semester })
      }
    })()
    return () => {
      cancel = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const mode = value?.mode ?? 'aktif'
  const taAktif = aktif?.tahunAjaran ?? '2026/2027'
  const semAktif: Semester = aktif?.semester ?? '2'

  function setMode(m: FilterPeriodeOpsi['mode']) {
    if (m === 'semua') onChange({ mode: 'semua' })
    else if (m === 'tanpa') onChange({ mode: 'tanpa' })
    else if (m === 'aktif') onChange({ mode: 'aktif', tahunAjaran: taAktif, semester: semAktif })
    else onChange({ mode: 'pilih', tahunAjaran: taAktif, semester: semAktif })
  }

  function pilihPeriode(tahunAjaran: string, semester: Semester) {
    onChange({ mode: 'pilih', tahunAjaran, semester })
  }

  return (
    <div
      className={
        className ??
        'flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-sm'
      }
    >
      <span className="font-medium text-slate-600">Periode</span>
      <div className="flex flex-wrap gap-1">
        <Tombol aktif={mode === 'aktif'} onClick={() => setMode('aktif')}>
          Aktif
          {aktif ? ` · ${labelSemester(semAktif).replace('Semester ', 'S')}` : ''}
        </Tombol>
        <Tombol aktif={mode === 'semua'} onClick={() => setMode('semua')}>
          Semua
        </Tombol>
        <Tombol aktif={mode === 'tanpa'} onClick={() => setMode('tanpa')}>
          Tanpa label
        </Tombol>
      </div>

      {daftar.length > 0 && (
        <select
          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
          value={
            value && (value.mode === 'pilih' || value.mode === 'aktif')
              ? `${value.tahunAjaran}|${value.semester}`
              : ''
          }
          onChange={(e) => {
            const [ta, sem] = e.target.value.split('|')
            if (ta && (sem === '1' || sem === '2')) pilihPeriode(ta, sem)
          }}
          aria-label="Pilih periode"
        >
          <option value="">Pilih periode…</option>
          {daftar.map((p) => (
            <option key={p.id} value={`${p.tahunAjaran}|${p.semester}`}>
              {labelPeriode(p)}
              {p.isDefault ? ' ★' : ''}
            </option>
          ))}
        </select>
      )}

      {ringkasan && <span className="ml-auto text-xs text-slate-500">{ringkasan}</span>}
    </div>
  )
}

function Tombol({
  aktif,
  onClick,
  children,
}: {
  aktif: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        aktif
          ? 'rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white'
          : 'rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'
      }
    >
      {children}
    </button>
  )
}
