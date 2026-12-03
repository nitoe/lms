import { useState } from 'react'
import { DAFTAR_KUALITAS, bacaKualitasAi, simpanKualitasAi, type KualitasAi } from '../lib/kualitasAi'

/** Pemilih mutu analisis AI (Hemat / Seimbang / Akurat). Pilihan disimpan di peramban dan dibaca saat memanggil AI. */
export default function PilihKualitasAi({ className = '' }: { className?: string }) {
  const [nilai, setNilai] = useState<KualitasAi>(() => bacaKualitasAi())
  const ket = DAFTAR_KUALITAS.find((x) => x.id === nilai)?.ket ?? ''
  return (
    <label className={`inline-flex items-center gap-1 text-xs text-slate-600 ${className}`} title={ket}>
      Mutu AI
      <select
        value={nilai}
        onChange={(e) => {
          const k = e.target.value as KualitasAi
          setNilai(k)
          simpanKualitasAi(k)
        }}
        className="rounded-md border border-slate-300 bg-white px-1.5 py-1 text-xs"
        aria-label="Mutu analisis AI"
      >
        {DAFTAR_KUALITAS.map((x) => (
          <option key={x.id} value={x.id}>
            {x.label}
          </option>
        ))}
      </select>
    </label>
  )
}
