/**
 * Modal pratinjau / kelola analisis hasil TKA seperti yang akan dilihat orang tua.
 * Menerima dokumen snapshot (dari bangunDokAnalisisOrtu atau muatAnalisisOrtu).
 *
 * Opsional: aksi Simpan draf, Publikasikan, Tarik (via callback dari parent).
 *
 * ANTIREGRESI §Tka.AnalisisOrtu
 */
import { useMemo, useState } from 'react'
import type {
  MapelAnalisisOrtu,
  SoalAnalisisOrtu,
  StatusSoalAnalisisOrtu,
  TkaAnalisisOrtuDok,
} from '../types/tkaAnalisisOrtu'
import { LABEL_STATUS_SOAL_ORTU } from '../types/tkaAnalisisOrtu'
import type { MapelOrtuTka } from '../types/tkaPublikasi'
import { LABEL_MAPEL_ORTU } from '../types/tkaPublikasi'
import { GambarSoal } from './soal/GambarSoal'

type Props = {
  open: boolean
  onClose: () => void
  dok: TkaAnalisisOrtuDok | null
  /**
   * pratinjau = data live di memori
   * draf = snapshot tersimpan belum portal
   * published = sudah di portal
   */
  mode?: 'pratinjau' | 'published' | 'draf'
  busy?: boolean
  pesan?: string
  error?: string
  /** Tampilkan aksi simpan (parent menangani tulis Firestore). */
  onSimpanDraf?: () => void
  onPublikasikan?: () => void
  onTarik?: () => void
  /** Buka ulang snapshot yang sudah di Firestore (published/draf). */
  onMuatTersimpan?: () => void
}

const URUTAN_MAPEL: MapelOrtuTka[] = ['BI', 'MTK', 'IPA']

const WARNA_STATUS: Record<
  StatusSoalAnalisisOrtu,
  { bg: string; text: string; ring: string }
> = {
  benar: { bg: 'bg-emerald-50', text: 'text-emerald-800', ring: 'ring-emerald-200' },
  salah: { bg: 'bg-red-50', text: 'text-red-800', ring: 'ring-red-200' },
  sebagian: { bg: 'bg-amber-50', text: 'text-amber-900', ring: 'ring-amber-200' },
  kosong: { bg: 'bg-slate-100', text: 'text-slate-600', ring: 'ring-slate-200' },
  manual: { bg: 'bg-sky-50', text: 'text-sky-900', ring: 'ring-sky-200' },
}

function BadgeStatus({ status }: { status: StatusSoalAnalisisOrtu }) {
  const w = WARNA_STATUS[status]
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${w.bg} ${w.text} ${w.ring}`}
    >
      {LABEL_STATUS_SOAL_ORTU[status]}
    </span>
  )
}

function KartuSoal({ s }: { s: SoalAnalisisOrtu }) {
  const bukaAwal =
    s.status === 'salah' || s.status === 'sebagian' || s.status === 'kosong'
  const [open, setOpen] = useState(bukaAwal)
  const border =
    s.status === 'benar'
      ? 'border-l-emerald-500'
      : s.status === 'salah'
        ? 'border-l-red-500'
        : s.status === 'sebagian'
          ? 'border-l-amber-500'
          : 'border-l-slate-300'

  return (
    <article
      className={`rounded-xl border border-slate-200 border-l-4 ${border} bg-white p-3 shadow-sm`}
    >
      <button
        type="button"
        className="mb-0 flex w-full flex-wrap items-center gap-2 text-left"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Klik untuk buka/tutup rincian"
      >
        <span className="text-[10px] text-slate-400" aria-hidden>
          {open ? '▼' : '▶'}
        </span>
        <span className="text-xs font-bold text-slate-500">No. {s.no}</span>
        <BadgeStatus status={s.status} />
        <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wide">
          {s.tipe}
        </span>
        {s.tipeMateri ? (
          <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
            {s.tipeMateri}
          </span>
        ) : null}
        <span className="ml-auto text-[11px] font-semibold tabular-nums text-slate-600">
          {s.skor}/{s.skorMaks}
        </span>
      </button>

      {!open ? (
        <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-snug text-slate-500">
          {s.teksSoal || '(tanpa teks)'}
        </p>
      ) : null}

      {open ? (
        <div className="mt-2 space-y-2">
          {s.stimulusHtml || s.stimulus ? (
            <div className="mb-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50/90 px-3 py-2.5">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Bacaan / stimulus
              </p>
              {s.stimulusHtml ? (
                <div
                  className={
                    'tka-an-stim text-[13.5px] leading-relaxed text-slate-800 ' +
                    '[&_p]:mb-1.5 [&_p:last-child]:mb-0 ' +
                    '[&_table]:my-2 [&_table]:w-full [&_table]:min-w-[16rem] [&_table]:border-collapse [&_table]:text-[12.5px] ' +
                    '[&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left [&_th]:font-semibold ' +
                    '[&_td]:border [&_td]:border-slate-300 [&_td]:px-2 [&_td]:py-1 ' +
                    '[&_img]:my-2 [&_img]:max-h-[220px] [&_img]:max-w-full [&_img]:rounded-lg'
                  }
                  dangerouslySetInnerHTML={{ __html: s.stimulusHtml }}
                />
              ) : (
                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-800">
                  {s.stimulus}
                </p>
              )}
            </div>
          ) : null}

          {s.gambarDataUrl ? (
            <div className="mb-1">
              <img
                src={s.gambarDataUrl}
                alt={`Gambar soal ${s.no}`}
                className="max-h-60 max-w-full rounded-lg border border-slate-200 object-contain"
                loading="lazy"
              />
            </div>
          ) : null}

          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
            {s.teksSoal || '(tanpa teks)'}
          </p>

          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg bg-slate-50 px-2.5 py-2 ring-1 ring-slate-100">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Jawaban ananda
              </p>
              <p className="mt-0.5 text-sm text-slate-800 whitespace-pre-wrap break-words">
                {s.jawabTeks || '(kosong)'}
              </p>
            </div>
            <div className="rounded-lg bg-muh-50/60 px-2.5 py-2 ring-1 ring-muh-100">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muh-700">
                Kunci jawaban
              </p>
              <p className="mt-0.5 text-sm text-slate-800 whitespace-pre-wrap break-words">
                {s.kunciTeks || '—'}
              </p>
            </div>
          </div>

          {s.pembahasan ? (
            <div className="mt-1 rounded-lg border border-dashed border-slate-200 bg-slate-50/80 px-2.5 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">
                Pembahasan
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">
                {s.pembahasan}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </article>
  )
}

/** Urutan materi kanonis (selaras MATERI_TKA). */
const URUT_MATERI_ORTU: Record<string, string[]> = {
  BI: ['Pemahaman Tekstual', 'Pemahaman Inferensial', 'Evaluasi dan Apresiasi'],
  MTK: ['Bilangan', 'Geometri dan Pengukuran', 'Data'],
  IPA: [
    'Pancaindra Manusia',
    'Siklus Hidup dan Pelestarian Makhluk Hidup',
    'Zat dan Wujudnya',
    'Energi dan Perubahannya',
    'Gaya dan Pengaruhnya',
    'Bumi dan Pelestarian SDA',
    'Sistem Organ Manusia',
    'Ekosistem dan Lingkungan',
    'Gelombang Bunyi dan Cahaya',
    'Energi Alternatif',
    'Bumi dan Antariksa',
  ],
}

function materiSoalModal(s: SoalAnalisisOrtu): string {
  if (s.tipeMateri && String(s.tipeMateri).trim()) return String(s.tipeMateri).trim()
  const judul = s.sumberPaketJudul
  if (!judul) return 'Lainnya / belum dilabeli'
  const lower = judul.toLowerCase()
  for (const m of [
    'Geometri dan Pengukuran',
    'Pemahaman Tekstual',
    'Pemahaman Inferensial',
    'Evaluasi dan Apresiasi',
    'Bilangan',
    'Data',
  ]) {
    if (lower.includes(m.toLowerCase())) return m
  }
  const m = judul.match(/\s*[—–\-]\s*([^—–\-]+)\s*$/)
  if (m?.[1]?.trim()) return m[1].trim()
  return 'Lainnya / belum dilabeli'
}

function kelompokSoalByMateri(soal: SoalAnalisisOrtu[], mapelKey: string) {
  const buckets = new Map<string, SoalAnalisisOrtu[]>()
  for (const s of soal) {
    const mat = materiSoalModal(s)
    const arr = buckets.get(mat) ?? []
    arr.push(s)
    buckets.set(mat, arr)
  }
  const kanon = URUT_MATERI_ORTU[mapelKey] ?? []
  const names = Array.from(buckets.keys())
  names.sort((a, b) => {
    if (a === 'Lainnya / belum dilabeli') return 1
    if (b === 'Lainnya / belum dilabeli') return -1
    const ia = kanon.indexOf(a)
    const ib = kanon.indexOf(b)
    if (ia >= 0 && ib >= 0) return ia - ib
    if (ia >= 0) return -1
    if (ib >= 0) return 1
    return a.localeCompare(b, 'id')
  })
  return names.map((nm) => ({ materi: nm, soal: buckets.get(nm)! }))
}


function MateriGroup({
  materi,
  soal,
}: {
  materi: string
  soal: SoalAnalisisOrtu[]
}) {
  const [open, setOpen] = useState(true)
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left hover:bg-slate-100"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Klik untuk buka/tutup kelompok"
      >
        <h4 className="text-xs font-bold text-slate-700">
          <span className="mr-1 text-[10px] text-slate-400" aria-hidden>
            {open ? '▼' : '▶'}
          </span>
          {materi}
        </h4>
        <span className="text-[11px] font-semibold text-slate-500">{soal.length} soal</span>
      </button>
      {open
        ? soal.map((s) => <KartuSoal key={s.soalId} s={s} />)
        : null}
    </div>
  )
}

function PanelMapel({
  m,
  filterSalah,
}: {
  m: MapelAnalisisOrtu
  filterSalah: boolean
}) {
  const soal = filterSalah
    ? m.soal.filter((s) => s.status === 'salah' || s.status === 'sebagian' || s.status === 'kosong')
    : m.soal

  const benar = m.soal.filter((s) => s.status === 'benar').length
  const total = m.soal.length
  const kelompok = kelompokSoalByMateri(soal, m.mapel)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2 rounded-xl bg-gradient-to-r from-muh-50 to-white px-3 py-2.5 ring-1 ring-muh-100">
        <div>
          <h3 className="text-sm font-bold text-muh-900">{m.label}</h3>
          {m.judulKuis ? (
            <p className="text-[11px] text-slate-500">{m.judulKuis}</p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="text-lg font-extrabold tabular-nums text-muh-800">
            {m.nilai100 != null ? m.nilai100 : '—'}
            <span className="text-xs font-semibold text-slate-500"> /100</span>
          </p>
          <p className="text-[11px] text-slate-500">
            {benar}/{total} benar · skor {m.skor}/{m.skorMaks}
          </p>
        </div>
      </div>

      {(() => {
        const nMateri = m.soal.filter((s) => !!(s.tipeMateri && String(s.tipeMateri).trim())).length
        const nJudul = m.soal.filter((s) => !!(s as { sumberPaketJudul?: string }).sumberPaketJudul).length
        const ok = nMateri > 0
        return (
          <div
            className={`rounded-lg px-3 py-2 text-[12px] font-medium ring-1 ${
              ok
                ? 'bg-emerald-50 text-emerald-900 ring-emerald-200'
                : 'bg-amber-50 text-amber-950 ring-amber-300'
            }`}
          >
            <strong>Diagnostik materi:</strong> terisi {nMateri}/{total}
            {' · '}
            judul paket sumber {nJudul}/{total}
            {!ok ? (
              <span className="mt-1 block font-normal text-[11px] leading-snug">
                Jika judul paket sumber = 0, soal kuis tidak punya jejak bank (sumberPaketJudul).
                Buka Atur kuis dan pastikan setiap butir menampilkan «← Bank Soal Paket … — Materi».
              </span>
            ) : null}
          </div>
        )
      })()}

      {soal.length === 0 ? (
        <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">
          {filterSalah
            ? 'Tidak ada soal yang perlu perhatian (semua benar).'
            : 'Belum ada soal pada mapel ini.'}
        </p>
      ) : (
        <div className="space-y-4">
          {kelompok.map((g) => (
            <MateriGroup key={g.materi} materi={g.materi} soal={g.soal} />
          ))}
        </div>
      )}
    </section>
  )
}

export default function AnalisisOrtuPratinjauModal({
  open,
  onClose,
  dok,
  mode = 'pratinjau',
  busy = false,
  pesan,
  error,
  onSimpanDraf,
  onPublikasikan,
  onTarik,
  onMuatTersimpan,
}: Props) {
  const [filterSalah, setFilterSalah] = useState(false)
  const [mapelAktif, setMapelAktif] = useState<MapelOrtuTka | 'semua'>('semua')

  const daftarMapel = useMemo(() => {
    if (!dok?.mapel) return [] as MapelAnalisisOrtu[]
    return URUTAN_MAPEL.map((k) => dok.mapel[k]).filter(
      (x): x is MapelAnalisisOrtu => !!x && Array.isArray(x.soal),
    )
  }, [dok])

  const labelMode =
    mode === 'published'
      ? 'Tampilan portal (published)'
      : mode === 'draf'
        ? 'Draf tersimpan'
        : 'Pratinjau (dari attempt saat ini)'

  if (!open) return null

  const adaAksi = !!(onSimpanDraf || onPublikasikan || onTarik || onMuatTersimpan)

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/45 p-1 sm:items-center sm:p-3 md:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="analisis-ortu-judul"
    >
      <div className="flex max-h-[96vh] w-full max-w-[min(1100px,96vw)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-muh-600">
                {labelMode}
              </p>
              <h2
                id="analisis-ortu-judul"
                className="truncate text-base font-bold text-slate-900"
              >
                Analisis jawaban TKA
              </h2>
              {dok ? (
                <p className="mt-0.5 text-xs text-slate-600">
                  <span className="font-semibold text-slate-800">{dok.siswaNama}</span>
                  {' · '}
                  Kelas {dok.kelas}
                  {' · '}
                  Tahap {dok.tahap}
                  {dok.published ? (
                    <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      Di portal
                    </span>
                  ) : dok.status === 'draf' && mode !== 'pratinjau' ? (
                    <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                      Draf
                    </span>
                  ) : null}
                </p>
              ) : (
                <p className="mt-0.5 text-xs text-slate-500">Tidak ada data.</p>
              )}
            </div>
            <button
              type="button"
              className="lms-btn-secondary shrink-0 text-xs"
              onClick={onClose}
              disabled={busy}
            >
              Tutup
            </button>
          </div>

          {dok && daftarMapel.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <div className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${
                    mapelAktif === 'semua'
                      ? 'bg-muh-600 text-white ring-muh-600'
                      : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                  }`}
                  onClick={() => setMapelAktif('semua')}
                >
                  Semua mapel
                </button>
                {daftarMapel.map((m) => (
                  <button
                    key={m.mapel}
                    type="button"
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${
                      mapelAktif === m.mapel
                        ? 'bg-muh-600 text-white ring-muh-600'
                        : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'
                    }`}
                    onClick={() => setMapelAktif(m.mapel)}
                  >
                    {LABEL_MAPEL_ORTU[m.mapel]}
                  </button>
                ))}
              </div>
              <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <input
                  type="checkbox"
                  className="rounded border-slate-300"
                  checked={filterSalah}
                  onChange={(e) => setFilterSalah(e.target.checked)}
                />
                Hanya yang perlu perhatian
              </label>
            </div>
          )}
        </header>

        {(error || pesan) && (
          <div className="shrink-0 space-y-1 border-b border-slate-100 px-4 py-2">
            {error ? (
              <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
                {error}
              </p>
            ) : null}
            {pesan ? (
              <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
                {pesan}
              </p>
            ) : null}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {!dok ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada data analisis untuk ditampilkan.
            </p>
          ) : daftarMapel.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              Belum ada mapel dengan jawaban pada snapshot ini.
            </p>
          ) : (
            <div className="space-y-6">
              {daftarMapel
                .filter((m) => mapelAktif === 'semua' || m.mapel === mapelAktif)
                .map((m) => (
                  <PanelMapel key={m.mapel} m={m} filterSalah={filterSalah} />
                ))}
            </div>
          )}

          {dok?.catatanGuru ? (
            <div className="mt-4 rounded-xl border border-slate-200 border-l-4 border-l-muh-600 bg-slate-50 px-3 py-2.5">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muh-700">
                Catatan guru
              </p>
              <p className="mt-0.5 whitespace-pre-line text-sm text-slate-700">
                {dok.catatanGuru}
              </p>
            </div>
          ) : null}
        </div>

        {adaAksi && dok ? (
          <div className="shrink-0 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
            {onMuatTersimpan ? (
              <button
                type="button"
                className="lms-btn-secondary text-xs"
                disabled={busy}
                onClick={onMuatTersimpan}
              >
                Lihat yang tersimpan
              </button>
            ) : null}
            {onSimpanDraf ? (
              <button
                type="button"
                className="lms-btn-secondary text-xs"
                disabled={busy}
                onClick={onSimpanDraf}
              >
                {busy ? 'Menyimpan…' : 'Simpan draf'}
              </button>
            ) : null}
            {onPublikasikan ? (
              <button
                type="button"
                className="lms-btn-primary text-xs"
                disabled={busy}
                onClick={onPublikasikan}
              >
                {busy ? 'Mempublikasikan…' : 'Publikasikan ke portal'}
              </button>
            ) : null}
            {onTarik && dok.published ? (
              <button
                type="button"
                className="text-xs font-semibold text-amber-800 hover:text-amber-950 disabled:opacity-50"
                disabled={busy}
                onClick={onTarik}
              >
                Tarik dari portal
              </button>
            ) : null}
          </div>
        ) : (
          <footer className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
            <p className="text-[11px] leading-relaxed text-slate-500">
              Tampilan ini meniru portal orang tua. Nomor soal mengikuti urutan cetak
              (objektif → isian → uraian). Pembahasan diambil dari bank soal bila diisi.
            </p>
          </footer>
        )}
      </div>
    </div>
  )
}
