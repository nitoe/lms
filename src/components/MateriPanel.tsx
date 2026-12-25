import { useCallback, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { aturBerbagiMateri, daftarMateri, daftarMateriLomba, hapusMateri, tambahMateri, tambahMateriGambarBerurutan } from '../lib/materi'
import { KELAS_LOMBA_BANK } from '../lib/lombaAkses'
import BerbagiKelasDialog from './BerbagiKelasDialog'
import { getTpMapelKelas } from '../lib/tpData'
import type { MateriLms } from '../types/materi'
import type { TpRingkas } from '../types/materi'
import MateriHalamanEditor from './materi/MateriHalamanEditor'
import MateriHalamanViewer from './materi/MateriHalamanViewer'
import MateriHtmlViewer from './materi/MateriHtmlViewer'
import MateriMediaViewer, { type MediaJenisPreview } from './materi/MateriMediaViewer'
import { ekstrakYoutubeId } from '../lib/materi'
import { jumlahHalaman } from '../lib/materiUi'
import { cetakMateriPdf } from '../lib/exportMateriCetak'
import {
  muatSampulTpMap,
  setSampulKartuMateri,
  setSampulKartuTp,
} from '../lib/materi'
import SampulKartuDialog from './materi/SampulKartuDialog'

type Props = {
  kelas: string
  mapel: string
  /** Jika diisi, konten di-scope ke lomba (kelas bank LB). */
  lombaId?: string
  /** Kelas untuk memuat daftar TP (boleh beda dari kelas simpan LB). */
  tpKelas?: string
}

type ModeForm = 'tutup' | 'pilih' | 'file' | 'youtube' | 'tautan' | 'halaman' | 'html'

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



const PILIHAN_MATERI: {
  id: Exclude<ModeForm, 'tutup' | 'pilih' | 'halaman'> | 'halaman'
  nama: string
  desc: string
  cocok: string
  accent: string
  rekomendasi?: boolean
}[] = [
  {
    id: 'halaman',
    nama: 'Halaman LMS',
    desc: 'Susun materi langsung di LMS: teks, gambar, dan beberapa halaman berurutan seperti buku digital.',
    cocok: 'Pelajaran lengkap, materi baru dari nol',
    accent: '#047857',
    rekomendasi: true,
  },
  {
    id: 'file',
    nama: 'Unggah file',
    desc: 'Kirim PDF, gambar, atau video dari komputer/HP. File disimpan di LMS.',
    cocok: 'Lembar kerja PDF, foto, rekaman singkat',
    accent: '#b91c1c',
  },
  {
    id: 'youtube',
    nama: 'Video YouTube',
    desc: 'Tempel tautan YouTube. Siswa menonton di dalam LMS tanpa mengunduh video.',
    cocok: 'Penjelasan video, demonstrasi, cerita',
    accent: '#dc2626',
  },
  {
    id: 'tautan',
    nama: 'Tautan luar',
    desc: 'Arahkan ke situs, Google Drive, Canva, Wordwall, atau sumber online lain.',
    cocok: 'Materi yang sudah ada di internet',
    accent: '#6d28d9',
  },
  {
    id: 'html',
    nama: 'Modul HTML',
    desc: 'Tempel atau unggah kode HTML interaktif (kuis mini, simulasi). Untuk guru yang terbiasa dengan HTML.',
    cocok: 'Modul interaktif khusus',
    accent: '#c2410c',
  },
]

function toneBuku(jenis: string): string {
  switch (jenis) {
    case 'halaman':
      return 'materi-buku--hal'
    case 'html':
      return 'materi-buku--html'
    case 'pdf':
      return 'materi-buku--pdf'
    case 'gambar':
      return 'materi-buku--img'
    case 'video':
      return 'materi-buku--vid'
    case 'youtube':
      return 'materi-buku--yt'
    case 'tautan':
      return 'materi-buku--url'
    default:
      return 'materi-buku--lain'
  }
}


function ringkasJenis(items: MateriLms[]): { label: string; n: number }[] {
  const map = new Map<string, number>()
  for (const m of items) {
    const l = labelJenis(m.jenis)
    map.set(l, (map.get(l) || 0) + 1)
  }
  return [...map.entries()]
    .map(([label, n]) => ({ label, n }))
    .sort((a, b) => b.n - a.n)
}

function metaBuku(m: MateriLms): string {
  const parts: string[] = []
  if (m.jenis === 'halaman') parts.push(`${jumlahHalaman(m)} hlm`)
  if (m.fileName) parts.push(m.fileName)
  if (m.ukuran) parts.push(formatUkuran(m.ukuran))
  if (m.dibuatOlehNama) parts.push(m.dibuatOlehNama)
  return parts.filter(Boolean).join(' · ')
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
  /** null = daftar kartu TP; string = kunci kelompok yang dibuka */
  const [tpAktif, setTpAktif] = useState<string | null>(null)
  const [sampulTpMap, setSampulTpMap] = useState<Record<string, string>>({})
  const [sampulDialog, setSampulDialog] = useState<
    | null
    | { tipe: 'tp'; kunci: string; judul: string; url?: string }
    | { tipe: 'materi'; id: string; judul: string; url?: string }
  >(null)

  const muat = useCallback(async () => {
    setError('')
    try {
      const [m, tp] = await Promise.all([
        lombaId ? daftarMateriLomba(lombaId, mapel) : daftarMateri(kelas, mapel),
        getTpMapelKelas(mapel, tpKelas || kelas),
      ])
      setList(m)
      setTpList(tp)
      try {
        const sm = await muatSampulTpMap(lombaId ? 'LB' : kelas, mapel)
        setSampulTpMap(sm)
      } catch {
        setSampulTpMap({})
      }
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

  const kelompokAktif = useMemo(
    () => (tpAktif ? kelompok.find((g) => g.key === tpAktif) : undefined),
    [kelompok, tpAktif],
  )

  useEffect(() => {
    if (tpAktif && list !== null && !kelompok.some((g) => g.key === tpAktif)) {
      setTpAktif(null)
    }
  }, [tpAktif, kelompok, list])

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
      {/* Toolbar: cari + satu tombol Tambah */}
      <div className="materi-toolbar">
        <div className="materi-toolbar-left">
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
        <button
          type="button"
          className="materi-btn-tambah"
          disabled={!tanpaTpWajib && tpList.length === 0}
          title={
            !tanpaTpWajib && tpList.length === 0
              ? 'Buat TP di Penilaian terlebih dahulu'
              : mode === 'pilih'
                ? 'Tutup pilihan'
                : 'Tambah materi baru'
          }
          onClick={() => {
            if (mode === 'pilih') {
              setMode('tutup')
              return
            }
            resetForm()
            setMode('pilih')
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden>
            <path d="M12 5v14M5 12h14" />
          </svg>
          {mode === 'pilih' ? 'Tutup' : 'Tambah materi'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Pemilih jenis — jelas untuk guru pemula */}
      {mode === 'pilih' && (
        <div className="materi-pilih" role="region" aria-label="Pilih jenis materi">
          <div className="materi-pilih-head">
            <div>
              <h3 className="materi-pilih-judul">Pilih jenis materi</h3>
              <p className="materi-pilih-sub">
                Setiap jenis punya kegunaan berbeda. Untuk materi pelajaran biasa, mulai dari{' '}
                <strong>Halaman LMS</strong> (disarankan).
              </p>
            </div>
            <button type="button" className="lms-btn-ghost" onClick={() => setMode('tutup')}>
              Batal
            </button>
          </div>
          <div className="materi-pilih-grid">
            {PILIHAN_MATERI.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`materi-pilih-kartu${p.rekomendasi ? ' materi-pilih-kartu--rekomendasi' : ''}`}
                style={{ ['--mp-accent' as string]: p.accent }}
                disabled={busy}
                onClick={() => {
                  if (p.id === 'halaman') {
                    setMode('tutup')
                    setEditHalaman(null)
                    return
                  }
                  setMode(p.id)
                }}
              >
                {p.rekomendasi && <span className="materi-pilih-badge">Disarankan</span>}
                <span className="materi-pilih-ikon" aria-hidden>
                  <JenisIcon
                    jenis={
                      p.id === 'file' ? 'pdf' : p.id === 'tautan' ? 'tautan' : p.id
                    }
                  />
                </span>
                <span className="materi-pilih-nama">{p.nama}</span>
                <p className="materi-pilih-desc">{p.desc}</p>
                <p className="materi-pilih-cocok">
                  <strong>Cocok untuk:</strong> {p.cocok}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Form file / youtube / tautan / html */}
      {mode !== 'tutup' && mode !== 'pilih' && mode !== 'halaman' && (
        <form onSubmit={(e) => void simpan(e)} className="materi-form">
          <div className="materi-form-head">
            <div>
              <button
                type="button"
                className="materi-form-kembali"
                onClick={() => {
                  resetForm()
                  setMode('pilih')
                }}
              >
                ← Ganti jenis materi
              </button>
              <h3 className="text-sm font-semibold text-slate-900 mt-1">
                {mode === 'file' && 'Unggah file'}
                {mode === 'youtube' && 'Video YouTube'}
                {mode === 'tautan' && 'Tautan luar'}
                {mode === 'html' && 'Modul HTML'}
              </h3>
            </div>
            <button type="button" className="lms-btn-ghost" onClick={resetForm}>
              Batal
            </button>
          </div>
          <div className="materi-form-grid">
            <label className="materi-field">
              Judul
              <input
                required
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Judul materi"
              />
            </label>
            <label className="materi-field">
              Bab / unit (opsional)
              <input
                value={bab}
                onChange={(e) => setBab(e.target.value)}
                placeholder="Otomatis dari TP bila kosong"
              />
            </label>
            <label className="materi-field materi-field--full">
              Deskripsi singkat (opsional)
              <textarea
                rows={2}
                value={deskripsi}
                onChange={(e) => setDeskripsi(e.target.value)}
                placeholder="Ringkasan untuk siswa"
              />
            </label>

            {mode === 'file' && (
              <label className="materi-field materi-field--full">
                File (PDF, gambar, atau video)
                <input
                  type="file"
                  accept="application/pdf,image/*,video/*"
                  multiple
                  onChange={(e) => {
                    const listFile = e.target.files ? Array.from(e.target.files) : []
                    setFiles(listFile)
                    setFile(listFile[0] || null)
                  }}
                />
                <span className="materi-hint">
                  Beberapa gambar sekaligus → tiap gambar menjadi satu materi halaman berurutan.
                </span>
                {files.length > 0 && (
                  <ul className="materi-file-list mt-1 text-[12px] text-slate-600">
                    {files.map((f) => (
                      <li key={f.name + f.size}>
                        {f.name} · {formatUkuran(f.size)}
                      </li>
                    ))}
                  </ul>
                )}
              </label>
            )}

            {(mode === 'youtube' || mode === 'tautan') && (
              <label className="materi-field materi-field--full">
                {mode === 'youtube' ? 'URL YouTube' : 'URL tautan'}
                <input
                  required
                  type="url"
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
                  Kode HTML
                  <textarea
                    rows={8}
                    value={kontenHtml}
                    onChange={(e) => setKontenHtml(e.target.value)}
                    className="font-mono text-[12px]"
                    placeholder="Tempel kode HTML di sini…"
                  />
                  <span className="materi-hint">
                    Atau unggah file .html di bawah. Gambar eksternal (imgbb, Drive, dll.) didukung.
                  </span>
                </label>
                <label className="materi-field materi-field--full">
                  Atau unggah file .html
                  <input
                    type="file"
                    accept=".html,text/html"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      setFile(f || null)
                      if (f) {
                        void f.text().then((t) => setKontenHtml(t))
                      }
                    }}
                  />
                </label>
              </>
            )}
          </div>

          <div className="materi-tp-block">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">
                Tujuan Pembelajaran
                <span className="font-normal text-slate-500"> (opsional, boleh lebih dari satu)</span>
              </span>
              {tpIds.length > 0 && (
                <span className="text-[11px] font-medium text-muh-700">
                  {tpIds.length} dipilih
                  {tpIds[0]
                    ? ` (TP ${tpList.find((x) => x.id === tpIds[0])?.nomorTp ?? '—'})`
                    : ''}
                </span>
              )}
            </div>
            {tpList.length === 0 ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] text-sky-900">
                Belum ada TP di Penilaian untuk <strong>{mapel}</strong> · {kelas}. Materi tetap
                bisa disimpan. Idealnya TP dibuat di aplikasi Penilaian (Setup TP).
              </div>
            ) : (
              <div className="materi-tp-list">
                {tpList.map((t) => {
                  const aktif = tpIds.includes(t.id)
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTpIds((prev) =>
                          prev.includes(t.id) ? prev.filter((x) => x !== t.id) : [...prev, t.id],
                        )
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
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            {mode === 'html' && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy || !kontenHtml.trim()}
                title={
                  kontenHtml.trim()
                    ? 'Lihat pratinjau sebelum menyimpan'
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
            {mode === 'file' && files.length > 0 && files.every((f) => f.type.startsWith('image/')) && (
              <button
                type="button"
                className="lms-btn-secondary"
                disabled={busy}
                onClick={() => {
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

      {list === null && <div className="lms-empty">Memuat materi…</div>}

      {list && list.length === 0 && mode === 'tutup' && (
        <div className="lms-empty">
          <p className="font-medium">Belum ada materi</p>
          <p className="mt-1">
            Tekan <strong>Tambah materi</strong>, lalu pilih jenis yang sesuai. Untuk pelajaran biasa,
            gunakan <strong>Halaman LMS</strong>.
          </p>
        </div>
      )}

      {list && list.length > 0 && filtered.length === 0 && (
        <div className="lms-empty">Tidak ada materi yang cocok dengan &ldquo;{q}&rdquo;.</div>
      )}

      {/* Tingkat 1: kartu TP */}
      {list && filtered.length > 0 && !tpAktif && (
        <div className="materi-tp-grid">
          {kelompok.map((g) => {
            const jenisList = ringkasJenis(g.items)
            return (
              <button
                key={g.key}
                type="button"
                className={`materi-tp-kartu${g.key === 'tanpa-tp' ? ' materi-tp-kartu--tanpa' : ''}${sampulTpMap[g.key] || g.items.find((x) => x.sampulKartuUrl)?.sampulKartuUrl ? ' materi-tp-kartu--sampul' : ''}`}
                style={
                  (sampulTpMap[g.key] || g.items.find((x) => x.sampulKartuUrl)?.sampulKartuUrl)
                    ? {
                        ['--materi-sampul' as string]: `url(${sampulTpMap[g.key] || g.items.find((x) => x.sampulKartuUrl)?.sampulKartuUrl})`,
                      }
                    : undefined
                }
                onClick={() => setTpAktif(g.key)}
              >
                <div className="materi-tp-kartu-top">
                  <h3 className="materi-tp-kartu-judul">{g.label}</h3>
                  <div className="materi-tp-kartu-count">
                    <b>{g.items.length}</b>
                    <span>materi</span>
                  </div>
                </div>
                {jenisList.length > 0 && (
                  <div className="materi-tp-kartu-jenis">
                    {jenisList.slice(0, 4).map((j) => (
                      <span key={j.label} className="materi-tp-chip">
                        {j.label}
                        {j.n > 1 ? ` · ${j.n}` : ''}
                      </span>
                    ))}
                  </div>
                )}
                <div className="materi-tp-kartu-foot">
                  <span className="materi-tp-kartu-cta">Buka rak →</span>
                  <span
                    role="button"
                    tabIndex={0}
                    className="materi-sampul-tombol"
                    onClick={(e) => {
                      e.stopPropagation()
                      setSampulDialog({
                        tipe: 'tp',
                        kunci: g.key,
                        judul: g.label,
                        url: sampulTpMap[g.key] || g.items.find((x) => x.sampulKartuUrl)?.sampulKartuUrl,
                      })
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        setSampulDialog({
                          tipe: 'tp',
                          kunci: g.key,
                          judul: g.label,
                          url: sampulTpMap[g.key] || g.items.find((x) => x.sampulKartuUrl)?.sampulKartuUrl,
                        })
                      }
                    }}
                  >
                    Sampul
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Tingkat 2: buku dalam TP terpilih */}
      {list && tpAktif && kelompokAktif && (
        <>
          <div className="materi-detail-bar">
            <button type="button" className="materi-detail-back" onClick={() => setTpAktif(null)}>
              ← Semua TP
            </button>
            <h3 className="materi-detail-judul">{kelompokAktif.label}</h3>
            <span className="materi-detail-meta">{kelompokAktif.items.length} materi</span>
          </div>
          <div className="materi-rak-grid">
            {kelompokAktif.items.map((m) => (
              <div key={m.id} className={`materi-buku ${toneBuku(m.jenis)}${m.sampulKartuUrl ? ' materi-buku--sampul' : ''}`}>
                <div
                  className="materi-buku-cover"
                  style={
                    m.sampulKartuUrl
                      ? { ['--materi-sampul' as string]: `url(${m.sampulKartuUrl})` }
                      : undefined
                  }
                >
                  <span className="materi-buku-jenis">{labelJenis(m.jenis)}</span>
                  <div className="materi-buku-judul">{m.judul}</div>
                  <div className="materi-buku-meta">{metaBuku(m) || m.deskripsi || ' '}</div>
                </div>
                <div className="materi-buku-aksi">
                  {m.jenis === 'halaman' ? (
                    <>
                      <button type="button" className="lms-btn-secondary" onClick={() => setBacaHalaman(m)}>
                        Baca
                      </button>
                      <button type="button" className="lms-btn-secondary" onClick={() => setEditHalaman(m)}>
                        Edit
                      </button>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        title="Cetak / simpan sebagai PDF"
                        onClick={() => void cetakMateri(m)}
                      >
                        PDF
                      </button>
                    </>
                  ) : m.jenis === 'html' && m.kontenHtml ? (
                    <>
                      <button type="button" className="lms-btn-secondary" onClick={() => setBacaHtml(m)}>
                        Baca
                      </button>
                      <button
                        type="button"
                        className="lms-btn-secondary"
                        title="Cetak / simpan sebagai PDF"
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
                    <a href={m.url} target="_blank" rel="noreferrer" className="lms-btn-secondary">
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
                    className="lms-btn-secondary"
                    disabled={busy}
                    onClick={() =>
                      setSampulDialog({
                        tipe: 'materi',
                        id: m.id,
                        judul: m.judul,
                        url: m.sampulKartuUrl,
                      })
                    }
                  >
                    Sampul
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void onHapus(m)}
                    className="materi-btn-danger"
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {sampulDialog && (
        <SampulKartuDialog
          key={sampulDialog.tipe === 'tp' ? sampulDialog.kunci : sampulDialog.id}
          open
          judul={sampulDialog.judul}
          konteks={
            sampulDialog.tipe === 'tp'
              ? `${mapel} · ${sampulDialog.judul}`
              : `${mapel} · ${sampulDialog.judul}`
          }
          kelas={lombaId ? 'LB' : kelas}
          mapel={mapel}
          urlSaatIni={sampulDialog.url}
          busy={busy}
          onTutup={() => setSampulDialog(null)}
          onSimpan={async (url) => {
            setBusy(true)
            setError('')
            try {
              if (sampulDialog.tipe === 'tp') {
                await setSampulKartuTp({
                  kelas: lombaId ? 'LB' : kelas,
                  mapel,
                  kunci: sampulDialog.kunci,
                  url,
                })
                setSampulTpMap((prev) => {
                  const next = { ...prev }
                  if (url) next[sampulDialog.kunci] = url
                  else delete next[sampulDialog.kunci]
                  return next
                })
              } else {
                await setSampulKartuMateri(sampulDialog.id, url)
                await muat()
              }
            } finally {
              setBusy(false)
            }
          }}
        />
      )}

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
