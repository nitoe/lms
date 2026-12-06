import { useState } from 'react'
import { bacaKonsensusAi, simpanKonsensusAi } from '../lib/kualitasAi'

/**
 * Cek ganda untuk kuis isian/uraian: 2 penilai AI; penilai ke-3 hanya untuk butir yang hasilnya berbeda.
 * Lebih konsisten dan lebih adil; biaya ± 2,3×. Pilihan disimpan di peramban (default aktif).
 * ANTIREGRESI §Kuis.AiNilai.v3.
 */
export default function PilihKonsensusAi({
  className = '',
  untuk = 'kuis',
}: {
  className?: string
  /** Objek yang dinilai; hanya mengubah teks petunjuk. Pilihan tersimpan SAMA untuk kuis dan tugas. */
  untuk?: 'kuis' | 'tugas'
}) {
  const [tiga, setTiga] = useState(() => bacaKonsensusAi() === 3)
  return (
    <label
      className={`inline-flex items-center gap-1.5 text-xs text-slate-600 ${className}`}
      title={`2 penilai AI memeriksa ${
        untuk === 'tugas' ? 'bukti tugas' : 'jawaban'
      }; penilai ke-3 hanya dipanggil untuk butir yang hasilnya berbeda. Lebih konsisten, biaya naik (hasil yang sudah tersimpan tidak dihitung lagi).`}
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
      {untuk === 'tugas' ? 'Cek ganda' : 'Cek ganda (±2,3×)'}
    </label>
  )
}
