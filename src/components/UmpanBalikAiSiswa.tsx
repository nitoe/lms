/**
 * Bagian umpan balik AI per siswa (kuis isian/uraian): hal yang dikuasai, hal yang perlu diulang, dan
 * rincian pemeriksaan poin pedoman per butir. Dipakai OfflineKuisPanel dan HasilKuisPanel.
 * Semua field v2 OPSIONAL (respons lama tetap tampil). ANTIREGRESI §Kuis.AiNilai.v2.
 */
import type { HasilAnalisisSiswaAi, PenilaianButirAi } from '../lib/analisisKuisAi'

const SIMBOL_POIN = { ada: '✓', sebagian: '◐', tidak: '✗' } as const

export function UmpanBalikAiSiswa({ hasil }: { hasil: HasilAnalisisSiswaAi }) {
  const kuat = hasil.kekuatan ?? []
  const ulang = hasil.perluDiulang ?? []
  if (kuat.length === 0 && ulang.length === 0) return null
  return (
    <div className="space-y-2 text-xs">
      {kuat.length > 0 && (
        <div>
          <p className="font-semibold text-emerald-800">Sudah dikuasai</p>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-slate-600">
            {kuat.map((x, i) => (
              <li key={i}>
                {x.no > 0 ? <span className="font-medium text-slate-700">Soal {x.no}: </span> : null}
                {x.hal}
              </li>
            ))}
          </ul>
        </div>
      )}
      {ulang.length > 0 && (
        <div>
          <p className="font-semibold text-amber-800">Perlu diulang</p>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-slate-600">
            {ulang.map((x, i) => (
              <li key={i}>
                <span className="font-medium text-slate-700">
                  {x.no > 0 ? `Soal ${x.no} — ` : ''}
                  {x.topik}.{' '}
                </span>
                {x.caraBelajar}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Rincian per butir: poin pedoman yang diperiksa AI, cara skor dihitung, dan kesepakatan penilai. */
export function CatatanPenilaianAi({ p }: { p: PenilaianButirAi }) {
  const poin = p.poin ?? []
  const turun = p.penyesuaian ?? []
  if (poin.length === 0 && turun.length === 0 && !p.miskonsepsi && !p.otomatis && !p.hitungan) return null
  return (
    <div className="mt-1 space-y-0.5 text-[11px] text-slate-500">
      {p.otomatis ? (
        <p>{p.otomatis === 'persis' ? 'Dinilai otomatis: sama dengan kunci.' : 'Dinilai otomatis: belum dijawab.'}</p>
      ) : null}
      {poin.length > 0 && (
        <ul className="space-y-0.5">
          {poin.map((x, i) => (
            <li key={i}>
              <span aria-label={x.status} className="font-semibold">
                {SIMBOL_POIN[x.status] ?? '?'}
              </span>{' '}
              {x.butir}
              {x.kutipan ? <span className="text-slate-400"> — «{x.kutipan}»</span> : null}
            </li>
          ))}
        </ul>
      )}
      {p.hitungan ? <p>{p.hitungan}</p> : null}
      {p.perluDicek ? (
        <p className="font-medium text-amber-700">
          ⚠ Penilai AI tidak sepakat{p.sepakat ? ` (${p.sepakat} sama dengan hasil akhir)` : ''} — periksa sendiri.
        </p>
      ) : p.keyakinan === 'sedang' && p.sepakat ? (
        <p className="text-slate-400">Kesepakatan penilai: {p.sepakat}.</p>
      ) : null}
      {p.miskonsepsi ? <p>Salah paham: {p.miskonsepsi}</p> : null}
      {turun.length > 0 && (
        <p className="text-amber-700">
          Skor diturunkan sistem{typeof p.skorAi === 'number' ? ` (AI semula ${p.skorAi})` : ''}: {turun.join(' ')}
        </p>
      )}
    </div>
  )
}
