/**
 * Bagian umpan balik AI per siswa (kuis isian/uraian): hal yang dikuasai, hal yang perlu diulang, dan
 * rincian pemeriksaan poin pedoman per butir. Dipakai OfflineKuisPanel dan HasilKuisPanel.
 * Semua field v2/v3 OPSIONAL (respons lama tetap tampil). ANTIREGRESI §Kuis.AiNilai.v2 dan §Kuis.AiNilai.v3.
 * v3: `RingkasKonsistensiAi` (status penguncian + model) dan lencana «terkunci»/«perlu dicek» per butir.
 */
import type { HasilAnalisisSiswaAi, PenilaianButirAi } from '../lib/analisisKuisAi'

const SIMBOL_POIN = { ada: '✓', sebagian: '◐', tidak: '✗' } as const

/**
 * v3: satu baris di atas hasil AI — apakah skor berasal dari hasil terkunci (jawaban sama → skor sama),
 * butir mana yang perlu dicek guru, dan model yang dipakai. Tidak menampilkan apa pun untuk respons lama.
 */
export function RingkasKonsistensiAi({ hasil }: { hasil: HasilAnalisisSiswaAi }) {
  const ai = hasil.penilaian.filter((p) => !p.otomatis)
  const adaV3 = !!hasil.meta?.versi || ai.some((p) => typeof p.terkunci === 'boolean')
  if (!adaV3) return null
  const terkunci = ai.filter((p) => p.terkunci).length
  const perlu = ai.filter((p) => p.perluDicek).map((p) => p.no)
  const modelList = hasil.meta?.modelList ?? (hasil.meta?.model ? [hasil.meta.model] : [])
  return (
    <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-600" role="status">
      {ai.length > 0 && (
        <p>
          {terkunci === ai.length ? (
            <span className="font-semibold text-emerald-700">🔒 Skor terkunci</span>
          ) : (
            <span className="font-semibold text-amber-700">
              🔓 {terkunci}/{ai.length} butir terkunci
            </span>
          )}{' '}
          {terkunci === ai.length
            ? '— jawaban yang sama selalu mendapat skor yang sama. Menilai ulang tidak mengubah hasil kecuali memakai «Nilai ulang».'
            : '— butir yang belum terkunci bisa berubah saat dinilai ulang.'}
        </p>
      )}
      {perlu.length > 0 && (
        <p className="text-amber-700">
          Perlu dicek guru: soal {perlu.join(', ')} (sampel AI tidak sepakat, hanya satu sampel, atau soal tanpa kunci tertulis).
        </p>
      )}
      {modelList.length > 0 && <p className="text-slate-500">Model: {modelList.join(', ')}</p>}
    </div>
  )
}

/** Lencana kecil per butir (v3). */
export function LencanaButirAi({ p }: { p: PenilaianButirAi }) {
  if (p.otomatis) return null
  if (typeof p.terkunci !== 'boolean' && !p.perluDicek) return null
  return (
    <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
      {p.terkunci ? (
        <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">terkunci</span>
      ) : null}
      {p.perluDicek ? (
        <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200">perlu dicek</span>
      ) : null}
    </span>
  )
}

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

/** Rincian per butir: poin pedoman yang diperiksa AI dan catatan bila skor diturunkan sistem. */
export function CatatanPenilaianAi({ p }: { p: PenilaianButirAi }) {
  const poin = p.poin ?? []
  const turun = p.penyesuaian ?? []
  if (poin.length === 0 && turun.length === 0 && !p.miskonsepsi && !p.otomatis) return null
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
      {p.miskonsepsi ? <p>Salah paham: {p.miskonsepsi}</p> : null}
      {turun.length > 0 && (
        <p className="text-amber-700">
          Skor diturunkan sistem{typeof p.skorAi === 'number' ? ` (AI semula ${p.skorAi})` : ''}: {turun.join(' ')}
        </p>
      )}
    </div>
  )
}
