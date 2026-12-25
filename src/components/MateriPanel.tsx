import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { aturBerbagiMateri, daftarMateri, daftarMateriLomba, hapusMateri, tambahMateri, tambahMateriGambarBerurutan } from '../lib/materi'
import { KELAS_LOMBA_BANK } from '../lib/lombaAkses'
import { adalahMapelTka } from '../lib/tkaAkses'
import BerbagiKelasDialog from './BerbagiKelasDialog'
import { labelKelasDibagikan } from '../lib/kelasLms'
import { getTpMapelKelas } from '../lib/tpData'
import type { MateriLms } from '../types/materi'
import type { TpRingkas } from '../types/materi'
import MateriHalamanEditor from './materi/MateriHalamanEditor'
import MateriHalamanViewer from './materi/MateriHalamanViewer'
import MateriHtmlViewer from './materi/MateriHtmlViewer'
import MateriMediaViewer, {
  jenisDariFileLokal,
  type MediaJenisPreview,
} from './materi/MateriMediaViewer'
import { ekstrakYoutubeId } from '../lib/materi'
import { jumlahHalaman } from '../lib/materiUi'
import { cetakMateriPdf } from '../lib/exportMateriCetak'

type Props = {
  kelas: string
  mapel: string
  /** Jika diisi, konten di-scope ke lomba (kelas bank LB). */
  lombaId?: string
  /** Kelas untuk memuat daftar TP (boleh beda dari kelas simpan LB). */
  tpKelas?: string
}

type ModeForm = 'tutup' | 'file' | 'youtube' | 'tautan' | 'halaman' | 'html'

function labelJenis(jenis: string): string {
  switch (jenis) {
    case 'pdf':
      return 'PDF'
    case 'gambar':
      return 'Gambar'
    case 'video':
      return 'Video'
    case 'youtube':
      return 'YouTube'
    case 'halaman':
      return 'Halaman'
    case 'html':
      return 'HTML'
    default:
      return 'Tautan'
  }
}

function formatUkuran(n?: number): string {
  if (!n) return ''
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / (1024 * 1024)).toFixed(1)} MB`
}

function JenisIcon({ jenis }: { jenis: string }) {
  const common = {
    width: 18,
    height: 18,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (jenis) {
    case 'pdf':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="9" y1="15" x2="15" y2="15" />
        </svg>
      )
    case 'gambar':
      return (
        <svg {...common}>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <circle cx="8.5" cy="8.5" r="1.5" />
          <polyline points="21 15 16 10 5 21" />
        </svg>
      )
    case 'video':
    case 'youtube':
      return (
        <svg {...common}>
          <polygon points="5 3 19 12 5 21 5 3" />
        </svg>
      )
    case 'halaman':
      return (
        <svg {...common}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          <line x1="8" y1="7" x2="16" y2="7" />
          <line x1="8" y1="11" x2="14" y2="11" />
        </svg>
      )
    case 'html':
      return (
        <svg {...common}>
          <polyline points="16 18 22 12 16 6" />
          <polyline points="8 6 2 12 8 18" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
          <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
        </svg>
      )
  }
}

function toneJenis(jenis: string): string {
  switch (jenis) {
    case 'pdf':
      return 'materi-tone--pdf'
    case 'gambar':
      return 'materi-tone--img'
    case 'video':
      return 'materi-tone--vid'
    case 'youtube':
      return 'materi-tone--yt'
    case 'halaman':
      return 'materi-tone--hal'
    case 'html':
      return 'materi-tone--html'
    default:
      return 'materi-tone--url'
  }
}

export default function MateriPanel({ kelas, mapel, lombaId, tpKelas }: Props) {
  const { profil } = useAuth()
  /**
   * TP selalu opsional: guru kelas dapat membuat materi meski bidang studi belum
   * mengisi TP di Penilaian. Lomba/TKA tetap tanpa blok TP wajib.
   * Selaras BankSoalPanel («Tanpa TP») — ANTIREGRESI §Materi.TanpaTp.
   */
  const tanpaTpWajib = true
  const [list, setList] = useState<MateriLms[] | null>(null)
  const [tpList, setTpList] = useState<TpRingkas[]>([])
  const [error, setError] = useState('')

  /** Cetak materi (halaman / HTML) ke PDF lewat jendela cetak browser. */
  async function cetakMateri(m: MateriLms) {
    setError('')
    try {
      await cetakMateriPdf({
        judul: m.judul,
        mapel: m.mapel,
        kelas: m.kelas,
        bab: m.bab,
        deskripsi: m.deskripsi,
        tp: m.tpNama ? `${m.tpNomor ? `TP ${m.tpNomor}. ` : ''}${m.tpNama}` : undefined,
        halaman: m.jenis === 'halaman' ? m.halaman : undefined,
        kontenHtml: m.jenis === 'html' ? m.kontenHtml : undefined,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyiapkan PDF.')
    }
  }
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<ModeForm>('tutup')
  const [q, setQ] = useState('')

  const [judul, setJudul] = useState('')
  const [deskripsi, setDeskripsi] = useState('')
  const [bab, setBab] = useState('')
  const [tpIds, setTpIds] = useState<string[]>([])
  const [url, setUrl] = useState('')
  const [file, setFile] = useState<File | null>(null)
  /** Mode file: bisa beberapa gambar → materi halaman berurutan. */
  const [files, setFiles] = useState<File[]>([])
  /** Kode / isi HTML (mode html). */
  const [kontenHtml, setKontenHtml] = useState('')
  /** Materi halaman yang sedang diedit (null = buat baru). */
  const [editHalaman, setEditHalaman] = useState<MateriLms | null | undefined>(undefined)
  /** Materi halaman yang dibuka pratinjau/baca di panel guru. */
  const [bacaHalaman, setBacaHalaman] = useState<MateriLms | null>(null)
  /** Materi HTML yang dibuka pratinjau di panel guru. */
  const [bacaHtml, setBacaHtml] = useState<MateriLms | null>(null)
  /** Pratinjau file / YouTube / tautan (form atau daftar). */
  const [bacaMedia, setBacaMedia] = useState<{
    judul: string
    deskripsi?: string
    jenis: MediaJenisPreview
    url: string
    fileName?: string
    lokal?: boolean
    /** Object URL yang perlu di-revoke saat tutup. */
    revokeUrl?: string
  } | null>(null)
  const [berbagiTarget, setBerbagiTarget] = useState<MateriLms | null>(null)

  const muat = useCallback(async () => {
    setError('')
    try {
      const [m, tp] = await Promise.all([
        lombaId ? daftarMateriLomba(lombaId, mapel) : daftarMateri(kelas, mapel),
        getTpMapelKelas(mapel, tpKelas || kelas),
      ])
      setList(m)
      setTpList(tp)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat materi.')
      setList([])
    }
  }, [kelas, mapel, lombaId, tpKelas])

  useEffect(() => {
    void muat()
  }, [muat])

  const filtered = useMemo(() => {
    if (!list) return []
    const s = q.trim().toLowerCase()
    if (!s) return list
    return list.filter(
      (m) =>
        m.judul.toLowerCase().includes(s) ||
        (m.deskripsi && m.deskripsi.toLowerCase().includes(s)) ||
        (m.tpNama && m.tpNama.toLowerCase().includes(s)) ||
        (m.bab && m.bab.toLowerCase().includes(s)) ||
        (m.fileName && m.fileName.toLowerCase().includes(s)),
    )
  }, [list, q])

  const kelompok = useMemo(() => {
    const map = new Map<string, MateriLms[]>()
    for (const m of filtered) {
      const key =
        m.tpId && m.tpNama
          ? `tp:${m.tpId}`
          : m.bab
            ? `bab:${m.bab}`
            : 'tanpa-tp'
      const arr = map.get(key) ?? []
      arr.push(m)
      map.set(key, arr)
    }
    const out: { key: string; label: string; items: MateriLms[] }[] = []
    for (const [key, items] of map) {
      let label = 'Tanpa Tujuan Pembelajaran'
      if (key.startsWith('tp:')) {
        const first = items[0]
        const nExtra = Array.isArray(first.tpIds) ? Math.max(0, first.tpIds.length - 1) : 0
        const baseLabel = first.tpNomor
          ? `TP ${first.tpNomor}. ${first.tpNama || ''}`.trim()
          : first.tpNama || 'Tujuan Pembelajaran'
        label = nExtra > 0 ? `${baseLabel} (+${nExtra} TP lain)` : baseLabel
      } else if (key.startsWith('bab:')) {
        label = key.slice(4)
      }
      out.push({ key, label, items })
    }
    out.sort((a, b) => {
      if (a.key === 'tanpa-tp' || a.key === 'lain') return 1
      if (b.key === 'tanpa-tp' || b.key === 'lain') return -1
      return a.label.localeCompare(b.label, 'id')
    })
    return out
  }, [filtered])

  function resetForm() {
    setJudul('')
    setDeskripsi('')
    setBab('')
    setTpIds([])
    setUrl('')
    setFile(null)
    setFiles([])
    setKontenHtml('')
    setMode('tutup')
  }

  async function simpan(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (!mapel || mapel === 'Wali kelas') {
        throw new Error('Pilih ruang kelas dengan mata pelajaran yang valid, bukan «Wali kelas».')
      }
      const selectedTps = tpIds
        .map((id) => tpList.find((t) => t.id === id))
        .filter((t): t is NonNullable<typeof t> => Boolean(t))
      // TP opsional — materi tanpa TP diizinkan (ANTIREGRESI §Materi.TanpaTp)
      // Primary = pertama terpilih (urut nomor TP agar stabil)
      const ordered = [...selectedTps].sort((a, b) => a.nomorTp - b.nomorTp)
      const primary = ordered[0]
      const base = {
        kelas: lombaId ? KELAS_LOMBA_BANK : kelas,
        mapel,
        ...(lombaId ? { lombaId } : {}),
        judul,
        deskripsi: deskripsi || undefined,
        bab: bab || undefined,
        tpId: primary?.id,
        tpNomor: primary?.nomorTp,
        tpNama: primary?.namaTp,
        tpIds: ordered.map((t) => t.id),
        namaGuru: profil?.nama,
      }

      if (mode === 'file' && files.length > 1) {
        // Beberapa gambar → materi jenis halaman, satu gambar per halaman (berurutan)
        await tambahMateriGambarBerurutan({
          ...base,
          files,
        })
      } else {
        await tambahMateri({
          ...base,
          file:
            mode === 'file'
              ? files[0] || file || undefined
              : mode === 'html'
                ? file || undefined
                : undefined,
          kontenHtml: mode === 'html' && kontenHtml.trim() ? kontenHtml : undefined,
          url: mode === 'youtube' || mode === 'tautan' ? url : undefined,
          jenisTautan: mode === 'youtube' ? 'youtube' : mode === 'tautan' ? 'tautan' : undefined,
        })
      }
      resetForm()
      await muat()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan materi.')
    } finally {
      setBusy(false)
    }
  }

  async function onHapus(m: MateriLms) {
    if (!confirm(`Hapus materi «${m.judul}»?`)) return
    setBusy(true)
    setError('')
    try {
      await hapusMateri(m)
      await muat()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus.')
    } finally {
      setBusy(false)
    }
  }

  const jumlah = list?.length ?? 0

  if (editHalaman !== undefined) {
    return (
      <MateriHalamanEditor
        kelas={lombaId ? KELAS_LOMBA_BANK : kelas}
        mapel={mapel}
        tpList={tpList}
        namaGuru={profil?.nama}
        materiAwal={editHalaman}
        lombaId={lombaId}
        onBatal={() => setEditHalaman(undefined)}
        onSelesai={() => {
          setEditHalaman(undefined)
          void muat()
        }}
      />
    )
  }

  if (bacaHalaman) {
    return (
      <MateriHalamanViewer
        materi={bacaHalaman}
        mode="guru"
        onTutup={() => setBacaHalaman(null)}
      />
    )
  }

  if (bacaHtml) {
    return (
      <MateriHtmlViewer
        materi={bacaHtml}
        mode="guru"
        onTutup={() => setBacaHtml(null)}
      />
    )
  }

  if (bacaMedia) {
    return (
      <MateriMediaViewer
        judul={bacaMedia.judul}
        deskripsi={bacaMedia.deskripsi}
        jenis={bacaMedia.jenis}
        url={bacaMedia.url}
        fileName={bacaMedia.fileName}
        lokal={bacaMedia.lokal}
        onTutup={() => {
          if (bacaMedia.revokeUrl) {
            try {
              URL.revokeObjectURL(bacaMedia.revokeUrl)
            } catch {
              /* ignore */
            }
          }
          setBacaMedia(null)
        }}
      />
    )
  }

  return (
    <div className="materi-panel">
      {/* Toolbar */}
      <div className="lms-toolbar materi-toolbar">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <span className="lms-count-pill">
            {list === null ? '…' : `${filtered.length}${q ? ` / ${jumlah}` : ''} materi`}
          </span>
          <div className="lms-search" style={{ maxWidth: '16rem' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3-3" />
            </svg>
            <input
              type="search"
              placeholder="Cari materi atau TP…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Cari materi"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!tanpaTpWajib && tpList.length === 0}
            title={!tanpaTpWajib && tpList.length === 0 ? 'Buat TP di Penilaian terlebih dahulu' : undefined}
            className={`lms-btn-primary ${mode === 'file' ? 'ring-2 ring-muh-300' : ''}`}
            onClick={() => setMode(mode === 'file' ? 'tutup' : 'file')}
          >
            + File
          </button>
          <button
            type="button"
            disabled={!tanpaTpWajib && tpList.length === 0}
            className={`lms-btn-secondary ${mode === 'youtube' ? 'ring-2 ring-muh-300' : ''}`}
            onClick={() => setMode(mode === 'youtube' ? 'tutup' : 'youtube')}
          >
            YouTube
          </button>
          <button
            type="button"
            disabled={!tanpaTpWajib && tpList.length === 0}
            className={`lms-btn-secondary ${mode === 'tautan' ? 'ring-2 ring-muh-300' : ''}`}
            onClick={() => setMode(mode === 'tautan' ? 'tutup' : 'tautan')}
          >
            Tautan
          </button>
          <button
            type="button"
            disabled={!tanpaTpWajib && tpList.length === 0}
            title={!tanpaTpWajib && tpList.length === 0 ? 'Buat TP di Penilaian terlebih dahulu' : 'Buat materi multi-halaman (teks + gambar)'}
            className="lms-btn-primary"
            onClick={() => {
              setMode('tutup')
              setEditHalaman(null)
            }}
          >
            + Halaman
          </button>
          <button
            type="button"
            disabled={!tanpaTpWajib && tpList.length === 0}
            title={
              !tanpaTpWajib && tpList.length === 0
                ? 'Buat TP di Penilaian terlebih dahulu'
                : 'Tempel kode HTML atau unggah file .html (gambar eksternal didukung)'
            }
            className={`lms-btn-secondary ${mode === 'html' ? 'ring-2 ring-muh-300' : ''}`}
            onClick={() => setMode(mode === 'html' ? 'tutup' : 'html')}
          >
            + HTML
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Form tambah */}
      {mode !== 'tutup' && (
        <form onSubmit={(e) => void simpan(e)} className="materi-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">
              {mode === 'file' && 'Unggah file materi'}
              {mode === 'youtube' && 'Tambah video YouTube'}
              {mode === 'tautan' && 'Tambah tautan'}
              {mode === 'html' && 'Materi dari kode / file HTML'}
            </h3>
            <button type="button" className="lms-btn-ghost" onClick={resetForm}>
              Batal
            </button>
          </div>

          <div className="materi-form-grid">
            <label className="materi-field">
              <span>Judul</span>
              <input
                required
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Contoh: Latihan perkalian"
              />
            </label>
            <label className="materi-field">
              <span>Bab / unit (opsional)</span>
              <input
                value={bab}
                onChange={(e) => setBab(e.target.value)}
                placeholder="Otomatis dari TP bila kosong"
              />
            </label>
            <label className="materi-field materi-field--full">
              <span>Deskripsi (opsional)</span>
              <textarea
                rows={2}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                placeholder="Petunjuk singkat untuk siswa"
              />
            </label>

            {mode === 'file' && (
              <label className="materi-field materi-field--full">
                <span>File (PDF / gambar / video)</span>
                <input
                  type="file"
                  required={files.length === 0}
                  multiple
                  accept=".pdf,image/*,video/*"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : []
                    setFiles(list)
                    setFile(list[0] ?? null)
                  }}
                />
                <span className="materi-hint">
                  PDF & gambar max 10 MB · video max 50 MB.
                  {files.length > 1
                    ? ` ${files.length} gambar dipilih → akan ditampilkan berurutan seperti halaman.`
                    : ' Pilih beberapa gambar sekaligus untuk materi berurutan (satu gambar = satu halaman).'}
                </span>
                {files.length > 0 && (
                  <ul className="materi-file-list mt-1 text-[12px] text-slate-600">
                    {files.map((f, i) => (
                      <li key={`${f.name}-${i}`}>
                        {i + 1}. {f.name}
                        {f.type.startsWith('image/') ? '' : ' (bukan gambar — multi hanya untuk gambar)'}
                      </li>
                    ))}
                  </ul>
                )}
              </label>
            )}
            {(mode === 'youtube' || mode === 'tautan') && (
              <label className="materi-field materi-field--full">
                <span>{mode === 'youtube' ? 'URL YouTube' : 'URL tautan'}</span>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder={
                    mode === 'youtube'
                      ? 'https://www.youtube.com/watch?v=…'
                      : 'https://…'
                  }
                />
              </label>
            )}
            {mode === 'html' && (
              <>
                <label className="materi-field materi-field--full">
                  <span>Tempel kode HTML</span>
                  <textarea
                    rows={8}
                    value={kontenHtml}
                    onChange={(e) => setKontenHtml(e.target.value)}
                    placeholder={'<p>Teks materi…</p>\n<img src="https://i.ibb.co/…/gambar.png" alt="Ilustrasi" />'}
                    className="font-mono text-[12px]"
                  />
                  <span className="materi-hint">
                    Gambar dari imgbb, Postimages, Google Drive, atau CDN lain akan dimuat jika URL
                    https valid. Skrip dan event handler dibuang otomatis demi keamanan.
                  </span>
                </label>
                <label className="materi-field materi-field--full">
                  <span>Atau unggah file .html / .htm (opsional jika sudah tempel)</span>
                  <input
                    type="file"
                    accept=".html,.htm,text/html"
                    onChange={(e) => {
                      const f = e.target.files?.[0] ?? null
                      setFile(f)
                      if (f) {
                        void f.text().then((t) => setKontenHtml(t)).catch(() => {})
                      }
                    }}
                  />
                  <span className="materi-hint">
                    Maks. ~400 KB karakter setelah dibersihkan. Isi file akan mengisi kotak di atas.
                  </span>
                </label>
              </>
            )}
          </div>

          {!lombaId && !adalahMapelTka(mapel) && (
          <div className="materi-tp-block">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Tujuan Pembelajaran
                <span className="font-normal text-slate-500"> (opsional, boleh lebih dari satu)</span>
              </span>
              {tpIds.length > 0 && (
                <span className="text-[11px] font-medium text-muh-700">
                  Terpilih: {tpIds.length} TP
                  {tpIds.length === 1
                    ? ` (TP ${tpList.find((x) => x.id === tpIds[0])?.nomorTp ?? '—'})`
                    : ` (${tpIds
                        .map((id) => tpList.find((x) => x.id === id)?.nomorTp)
                        .filter(Boolean)
                        .sort((a, b) => Number(a) - Number(b))
                        .join(', ')})`}
                </span>
              )}
            </div>
            {tpList.length === 0 ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] text-sky-900">
                Belum ada TP di Penilaian untuk <strong>{mapel}</strong> · {kelas}. Materi tetap
                bisa disimpan <strong>tanpa TP</strong> (untuk guru kelas bila bidang studi belum
                mengisi TP). Idealnya TP dibuat di aplikasi Penilaian (Setup TP).
              </div>
            ) : (
              <div
                role="listbox"
                aria-multiselectable="true"
                aria-label="Pilih Tujuan Pembelajaran (boleh lebih dari satu)"
                className="materi-tp-list"
              >
                {tpList.map((t) => {
                  const aktif = tpIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="option"
                      aria-selected={aktif}
                      onClick={() => {
                        setTpIds((prev) => {
                          if (prev.includes(t.id)) {
                            return prev.filter((id) => id !== t.id)
                          }
                          return [...prev, t.id]
                        })
                        if (!bab) setBab(`TP ${t.nomorTp}`)
                      }}
                      className={`materi-tp-item ${aktif ? 'materi-tp-item--on' : ''}`}
                    >
                      <span className={`materi-tp-num ${aktif ? 'materi-tp-num--on' : ''}`}>
                        {t.nomorTp}
                      </span>
                      <span className="text-[13px] leading-snug">{t.namaTp}</span>
                    </button>
                  )
                })}
              </div>
            )}
            <input type="hidden" value={tpIds.join(',')} readOnly />
          </div>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button type="button" className="lms-btn-secondary" onClick={resetForm} disabled={busy}>
              Batal
            </button>
            {mode === 'html' && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy || !kontenHtml.trim()}
                title={
                  kontenHtml.trim()
                    ? 'Lihat pratinjau sebelum menyimpan — pastikan gambar dan tampilan benar'
                    : 'Isi atau unggah HTML terlebih dahulu'
                }
                onClick={() => {
                  const judulPratinjau = judul.trim() || 'Pratinjau HTML'
                  setBacaHtml({
                    id: 'pratinjau-lokal',
                    kelas: lombaId ? 'LB' : kelas,
                    mapel,
                    judul: judulPratinjau,
                    deskripsi: deskripsi || undefined,
                    jenis: 'html',
                    kontenHtml,
                    urutan: 0,
                    dibuatOleh: '',
                  })
                }}
              >
                Pratinjau
              </button>
            )}
            {mode === 'youtube' && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy || !url.trim() || !ekstrakYoutubeId(url)}
                title={
                  ekstrakYoutubeId(url)
                    ? 'Pratinjau video YouTube sebelum menyimpan'
                    : 'Masukkan URL YouTube yang valid'
                }
                onClick={() => {
                  setBacaMedia({
                    judul: judul.trim() || 'Pratinjau YouTube',
                    deskripsi: deskripsi || undefined,
                    jenis: 'youtube',
                    url: url.trim(),
                    lokal: true,
                  })
                }}
              >
                Pratinjau
              </button>
            )}
            {mode === 'tautan' && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy || !url.trim()}
                title={url.trim() ? 'Pratinjau tautan sebelum menyimpan' : 'Isi URL terlebih dahulu'}
                onClick={() => {
                  setBacaMedia({
                    judul: judul.trim() || 'Pratinjau tautan',
                    deskripsi: deskripsi || undefined,
                    jenis: 'tautan',
                    url: url.trim(),
                    lokal: true,
                  })
                }}
              >
                Pratinjau
              </button>
            )}
            {mode === 'file' && files.length === 1 && (() => {
              const f = files[0]
              const j = jenisDariFileLokal(f)
              if (!j) return null
              return (
                <button
                  type="button"
                  className="lms-btn-secondary"
                  disabled={busy}
                  title="Pratinjau file sebelum menyimpan"
                  onClick={() => {
                    const objectUrl = URL.createObjectURL(f)
                    setBacaMedia({
                      judul: judul.trim() || f.name || 'Pratinjau file',
                      deskripsi: deskripsi || undefined,
                      jenis: j,
                      url: objectUrl,
                      fileName: f.name,
                      lokal: true,
                      revokeUrl: objectUrl,
                    })
                  }}
                >
                  Pratinjau
                </button>
              )
            })()}
            {mode === 'file' && files.length > 1 && files.every((f) => f.type.startsWith('image/')) && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy}
                title="Pratinjau urutan gambar sebelum menyimpan"
                onClick={() => {
                  // Pratinjau gambar pertama; pesan jumlah di deskripsi
                  const f = files[0]
                  const objectUrl = URL.createObjectURL(f)
                  setBacaMedia({
                    judul: judul.trim() || 'Pratinjau gambar berurutan',
                    deskripsi:
                      (deskripsi ? deskripsi + ' · ' : '') +
                      `${files.length} gambar akan menjadi ${files.length} halaman berurutan. Menampilkan gambar 1/${files.length}.`,
                    jenis: 'gambar',
                    url: objectUrl,
                    fileName: f.name,
                    lokal: true,
                    revokeUrl: objectUrl,
                  })
                }}
              >
                Pratinjau
              </button>
            )}
            <button
              type="submit"
              className="lms-btn-primary"
              disabled={
                busy ||
                (!tanpaTpWajib && tpIds.length === 0) ||
                (mode === 'html' && !kontenHtml.trim() && !file) ||
                (mode === 'file' && files.length === 0 && !file) ||
                (mode === 'youtube' && !url.trim()) ||
                (mode === 'tautan' && !url.trim())
              }
            >
              {busy ? 'Menyimpan…' : 'Simpan materi'}
            </button>
          </div>
        </form>
      )}

      {list === null && (
        <div className="lms-empty">Memuat materi…</div>
      )}

      {list && list.length === 0 && mode === 'tutup' && (
        <div className="lms-empty">
          <p className="font-medium text-slate-700">Belum ada materi</p>
          <p className="mt-1">
            {tanpaTpWajib
            ? 'Buat materi halaman, unggah file, kode HTML, YouTube, atau tautan.'
            : 'Buat materi halaman (teks + gambar), unggah file, kode HTML, YouTube, atau tautan. TP opsional — boleh tanpa TP bila belum tersedia di Penilaian.'}
          </p>
        </div>
      )}

      {list && list.length > 0 && filtered.length === 0 && (
        <div className="lms-empty">Tidak ada materi yang cocok dengan &ldquo;{q}&rdquo;.</div>
      )}

      {kelompok.map((g) => (
        <section
          key={g.key}
          className={`materi-group${g.key === 'tanpa-tp' ? ' materi-group--tanpa' : ''}`}
        >
          <h3 className="materi-group-title">
            <span className="min-w-0 flex-1">{g.label}</span>
            <span className="materi-group-count" title={`${g.items.length} materi`}>
              {g.items.length}
            </span>
          </h3>
          <ul className="materi-list">
            {g.items.map((m) => (
              <li key={m.id} className="materi-item" data-jenis={m.jenis}>
                <div className={`materi-item-icon ${toneJenis(m.jenis)}`} aria-hidden>
                  <JenisIcon jenis={m.jenis} />
                </div>
                <div className="materi-item-body">
                  <div className="materi-item-title">{m.judul}</div>
                  {m.deskripsi && (
                    <p className="materi-item-desc">{m.deskripsi}</p>
                  )}
                  <div className="materi-item-meta">
                    <span className="materi-jenis-chip">{labelJenis(m.jenis)}</span>
                    {m.jenis === 'halaman' && (
                      <span>{jumlahHalaman(m)} halaman</span>
                    )}
                    {m.fileName && <span>{m.fileName}</span>}
                    {m.ukuran ? <span>{formatUkuran(m.ukuran)}</span> : null}
                    {m.dibuatOlehNama && <span>{m.dibuatOlehNama}</span>}
                    {String(m.kelas || '').toUpperCase() !== String(kelas).toUpperCase() && (
                      <span className="materi-jenis-chip" title="Materi dari kelas lain">Dari {m.kelas}</span>
                    )}
                    {labelKelasDibagikan(m.kelas, m.kelasList) && String(m.kelas || '').toUpperCase() === String(kelas).toUpperCase() && (
                      <span className="materi-jenis-chip" title="Dibagikan ke kelas paralel">
                        Dibagikan · {labelKelasDibagikan(m.kelas, m.kelasList)}
                      </span>
                    )}
                  </div>
                </div>
                <div className="materi-item-actions">
                  {m.jenis === 'halaman' ? (
                    <>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        onClick={() => setBacaHalaman(m)}
                      >
                        Baca
                      </button>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        onClick={() => setEditHalaman(m)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        title="Cetak / simpan materi sebagai PDF untuk dipakai offline"
                        onClick={() => void cetakMateri(m)}
                      >
                        PDF
                      </button>
                    </>
                  ) : m.jenis === 'html' && m.kontenHtml ? (
                    <>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        onClick={() => setBacaHtml(m)}
                      >
                        Baca
                      </button>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        title="Cetak / simpan materi sebagai PDF untuk dipakai offline"
                        onClick={() => void cetakMateri(m)}
                      >
                        PDF
                      </button>
                    </>
                  ) : m.url &&
                    (m.jenis === 'youtube' ||
                      m.jenis === 'gambar' ||
                      m.jenis === 'video' ||
                      m.jenis === 'pdf' ||
                      m.jenis === 'tautan') ? (
                    <button
                      type="button"
                      className="lms-btn-secondary"
                      onClick={() =>
                        setBacaMedia({
                          judul: m.judul,
                          deskripsi: m.deskripsi,
                          jenis: m.jenis as MediaJenisPreview,
                          url: m.url!,
                          fileName: m.fileName,
                        })
                      }
                    >
                      Baca
                    </button>
                  ) : m.url ? (
                    <a
                      href={m.url}
                      target="_blank"
                      rel="noreferrer"
                      className="lms-btn-secondary"
                    >
                      Buka
                    </a>
                  ) : null}
                  {String(m.kelas || '').toUpperCase() === String(kelas).toUpperCase() && (
                    <button
                      type="button"
                      className="lms-btn-secondary"
                      disabled={busy}
                      onClick={() => setBerbagiTarget(m)}
                    >
                      Bagikan
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onHapus(m)}
                    className="materi-btn-danger"
                  >
                    Hapus
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <BerbagiKelasDialog
        open={!!berbagiTarget}
        judulItem={berbagiTarget?.judul || ''}
        jenis="materi"
        kelasUtama={berbagiTarget?.kelas || kelas}
        mapel={mapel}
        kelasListSaatIni={berbagiTarget?.kelasList}
        profil={profil}
        busy={busy}
        onBatal={() => setBerbagiTarget(null)}
        onSimpan={async (list) => {
          if (!berbagiTarget) return
          setBusy(true)
          setError('')
          try {
            await aturBerbagiMateri(berbagiTarget.id, berbagiTarget.kelas, list)
            setBerbagiTarget(null)
            await muat()
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Gagal mengatur berbagi.')
          } finally {
            setBusy(false)
          }
        }}
      />
    </div>
  )
}
