import { useState } from 'react'
import { bacaKonsensusAi, simpanKonsensusAi } from '../lib/kualitasAi'

/**
 * Penilaian ganda untuk kuis isian/uraian: 3 penilai AI paralel, status poin diambil yang disepakati.
 * Lebih konsisten dan lebih adil; biaya ± 3×. Pilihan disimpan di peramban (default aktif).
 * ANTIREGRESI §Kuis.AiNilai.v3.
 */
export default function PilihKonsensusAi({ className = '' }: { className?: string }) {
  const [tiga, setTiga] = useState(() => bacaKonsensusAi() === 3)
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-xs text-slate-600 ${className}`}
      title="3 penilai AI memeriksa jawaban lalu diambil yang disepakati: hasil lebih konsisten. Biaya ± 3× (hasil yang sudah tersimpan tidak dihitung lagi)."
    >
      <input
        type="checkbox"
        checked={tiga}
        onChange={(e) => {
          setTiga(e.target.checked)
          simpanKonsensusAi(e.target.checked ? 3 : 1)
        }}
        className="h-3.5 w-3.5 rounded border-slate-300"
      />
      Cek ganda (3×)
    </label>
  )
}
