import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  bersihkanGambarYatim,
  halamanKosong,
  idBaru,
  simpanMateriHalaman,
  tambahMateriHalaman,
  unggahDataUrlHalaman,
  unggahGambarHalaman,
} from '../../lib/materi'
import {
  bolehGenerateMateriAi,
  drafKeBlokEditor,
  generateDanSimpanIlustrasiMateri,
  generateMateriHalamanAi,
  ringkasHalamanSebelumnya,
  ringkasHalamanUntukAi,
} from '../../lib/generateMateriAi'
import {
  adalahDataUriGambar,
  buatTemplateMateriHalamanJson,
  eksporSatuHalamanKeJson,
  parseJsonMateriHalaman,
  peringatanMetadataMateri,
  unduhTeksSebagaiFile,
} from '../../lib/importMateriHalaman'
import type { MateriBlok, MateriHalaman, MateriLms, TpRingkas } from '../../types/materi'
import {
  BATAS_BLOK_PER_HALAMAN,
  BATAS_HALAMAN_PER_MATERI,
  BATAS_UKURAN,
} from '../../types/materi'
import { bersihHtmlMateri, materiPunyaRumus, materiTakBisaVisual } from '../../lib/html'
import { ambilGambarDariClipboardApi } from '../../lib/gambar'
import MateriRichEditor from './MateriRichEditor'
import MateriTeksPratinjau from './MateriTeksPratinjau'
import { MateriMediaEditor } from './MateriMediaBlok'
import { cetakMateriPdf } from '../../lib/exportMateriCetak'
import MateriHalamanViewer from './MateriHalamanViewer'


/** True jika halaman belum punya isi berarti (kosong untuk empty-state). */
function halamanTanpaIsi(h: MateriHalaman | undefined): boolean {
  if (!h?.blok?.length) return true
  return h.blok.every((b) => {
    if (b.tipe === 'teks') {
      const teks = (b.html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').trim()
      return !teks
    }
    if (b.tipe === 'gambar') return !(b.url || '').trim()
    if (b.tipe === 'video' || b.tipe === 'audio') return !(b.url || '').trim()
    return true
  })
}

type Props = {
  kelas: string
  mapel: string
  tpList: TpRingkas[]
  namaGuru?: string
  /** null = buat baru */
  materiAwal: MateriLms | null
  /** Scope Lomba — diteruskan ke tambahMateriHalaman (ANTIREGRESI §Lomba.10). */
  lombaId?: string
  onSelesai: () => void
  onBatal: () => void
}

type Meta = {
  judul: string
  deskripsi: string
  bab: string
  /** Semua TP terpilih (boleh >1). Primary = urut nomor terkecil saat simpan. */
  tpIds: string[]
}

function salinHalaman(list: MateriHalaman[]): MateriHalaman[] {
  return list.map((h, i) => ({
    id: h.id || idBaru('h'),
    judul: h.judul || '',
    urutan: typeof h.urutan === 'number' ? h.urutan : i,
    blok: (h.blok || []).map((b) => {
      if (b.tipe === 'teks') {
        return { id: b.id || idBaru('b'), tipe: 'teks' as const, html: b.html || '' }
      }
      if (b.tipe === 'video' || b.tipe === 'audio') {
        return { ...b, id: b.id || idBaru('b') }
      }
      return {
        id: b.id || idBaru('b'),
        tipe: 'gambar' as const,
        url: b.url || '',
        storagePath: b.storagePath,
        alt: b.alt,
        caption: b.caption,
        petunjukGambar: b.petunjukGambar,
      }
    }),
  }))
}

/**
 * Editor materi multi-halaman (V1: blok teks + gambar).
 * Layout: bilah atas tetap + panel meta bisa dilipat + sidepanel halaman bisa disembunyikan.
 */
export default function MateriHalamanEditor({
  kelas,
  mapel,
  tpList,
  namaGuru,
  materiAwal,
  lombaId,
  onSelesai,
  onBatal,
}: Props) {
  const { user } = useAuth()
  const bolehAi = bolehGenerateMateriAi(user?.uid)
  const [meta, setMeta] = useState<Meta>(() => {
    const awalIds =
      Array.isArray(materiAwal?.tpIds) && materiAwal!.tpIds!.length > 0
        ? [...materiAwal!.tpIds!]
        : materiAwal?.tpId
          ? [materiAwal.tpId]
          : []
    return {
      judul: materiAwal?.judul || '',
      deskripsi: materiAwal?.deskripsi || '',
      bab: materiAwal?.bab || '',
      tpIds: awalIds,
    }
  })
  const [petunjukAi, setPetunjukAi] = useState('')
  const [busyAi, setBusyAi] = useState(false)
  /** id blok gambar yang sedang digenerate AI */
  const [busyGambarId, setBusyGambarId] = useState<string | null>(null)
  const [halaman, setHalaman] = useState<MateriHalaman[]>(() => {
    if (materiAwal?.halaman?.length) return salinHalaman(materiAwal.halaman)
    return [halamanKosong(0)]
  })
  const [aktifIdx, setAktifIdx] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<'edit' | 'pratinjau'>('edit')
  const fileRef = useRef<HTMLInputElement>(null)
  /** Blok yang sedang memilih file lewat dialog «Unggah file» / «Ganti file». */
  const [unggahUntukBlok, setUnggahUntukBlok] = useState<string | null>(null)
  /**
   * Blok yang «siap menerima tempel» (Ctrl+V). Diisi tombol «Tempel» bila Clipboard API
   * tidak tersedia / izin ditolak. Terpisah dari unggahUntukBlok (ANTIREGRESI §Materi.TempelGambar).
   */
  const [blokSiapTempel, setBlokSiapTempel] = useState<string | null>(null)
  /**
   * Mode sumber HTML per blok teks.
   * Mode Visual (Tiptap + ekstensi tabel/lipat/garis/kode/sorot) memuat hampir semua elemen
   * materi, jadi blok TIDAK lagi dikunci ke HTML. Hanya blok yang memuat elemen yang belum
   * didukung Visual (dl/dt/dd, caption — lihat materiTakBisaVisual) dibuka di mode HTML,
   * dan itu pun tombol Visual tetap bisa dipilih (dengan konfirmasi). ANTIREGRESI §Materi.VisualHtml.
   */
  const [modeHtmlBlok, setModeHtmlBlok] = useState<Record<string, boolean>>(() => {
    const awal: Record<string, boolean> = {}
    const list = materiAwal?.halaman || []
    for (const h of list) {
      for (const b of h.blok || []) {
        if (b.tipe === 'teks' && materiTakBisaVisual(b.html)) awal[b.id] = true
      }
    }
    return awal
  })

  /** Panel daftar halaman (kiri) — default terbuka di desktop. */
  const [panelHalaman, setPanelHalaman] = useState(true)
  /**
   * Alur 2 langkah: identitas (judul/TP) → isi halaman.
   * Materi baru mulai di identitas; edit yang sudah berjudul langsung ke isi.
   * ANTIREGRESI §Materi.TanpaTp — TP tetap opsional.
   */
  const [langkah, setLangkah] = useState<'identitas' | 'isi'>(() =>
    Boolean(materiAwal?.judul?.trim()) ? 'isi' : 'identitas',
  )
  /** Filter daftar TP (chip + cari). */
  const [cariTp, setCariTp] = useState('')
  /** Panel AI halaman — default tertutup agar tidak membingungkan guru baru. */
  const [panelAi, setPanelAi] = useState(false)
  /** Panel unduh template / impor JSON halaman. */
  const [panelImpor, setPanelImpor] = useState(false)
  const [modeImpor, setModeImpor] = useState<'ganti-aktif' | 'tambah'>('tambah')
  const [infoImpor, setInfoImpor] = useState('')
  const importRef = useRef<HTMLInputElement>(null)

  const aktif = halaman[aktifIdx] ?? halaman[0]
  const tpTerpilihList = meta.tpIds
    .map((id) => tpList.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .sort((a, b) => a.nomorTp - b.nomorTp)
  const tpTerpilih = tpTerpilihList[0]
  const metaLengkap = Boolean(meta.judul.trim())
  const tpTampil = useMemo(() => {
    const q = cariTp.trim().toLowerCase()
    if (!q) return tpList
    return tpList.filter(
      (x) =>
        String(x.nomorTp).includes(q) ||
        (x.namaTp || '').toLowerCase().includes(q),
    )
  }, [tpList, cariTp])

  const updateAktif = useCallback(
    (fn: (h: MateriHalaman) => MateriHalaman) => {
      setHalaman((prev) => {
        const i = Math.max(0, Math.min(aktifIdx, prev.length - 1))
        return prev.map((h, idx) => (idx === i ? fn(h) : h))
      })
    },
    [aktifIdx],
  )

  function tambahHalaman() {
    if (halaman.length >= BATAS_HALAMAN_PER_MATERI) {
      setError(`Maksimal ${BATAS_HALAMAN_PER_MATERI} halaman.`)
      return
    }
    setError('')
    const baru = halamanKosong(halaman.length)
    setHalaman((prev) => [...prev, baru])
    setAktifIdx(halaman.length)
    setPanelHalaman(true)
  }

  function hapusHalaman(idx: number) {
    if (halaman.length <= 1) {
      setError('Minimal satu halaman.')
      return
    }
    if (!confirm(`Hapus halaman ${idx + 1}?`)) return
    setHalaman((prev) => {
      const next = prev.filter((_, i) => i !== idx).map((h, i) => ({ ...h, urutan: i }))
      return next
    })
    setAktifIdx((i) => Math.max(0, Math.min(i, halaman.length - 2)))
  }

  function pindahHalaman(idx: number, arah: -1 | 1) {
    const target = idx + arah
    if (target < 0 || target >= halaman.length) return
    setHalaman((prev) => {
      const next = [...prev]
      const tmp = next[idx]
      next[idx] = next[target]
      next[target] = tmp
      return next.map((h, i) => ({ ...h, urutan: i }))
    })
    setAktifIdx(target)
  }

  function setJudulHalaman(judul: string) {
    updateAktif((h) => ({ ...h, judul }))
  }

  function updateBlok(blokId: string, patch: Partial<MateriBlok>) {
    updateAktif((h) => ({
      ...h,
      blok: h.blok.map((b) => {
        if (b.id !== blokId) return b
        if (b.tipe === 'teks' && (patch as { html?: string }).html !== undefined) {
          return { ...b, html: (patch as { html: string }).html }
        }
        if (b.tipe === 'gambar' || b.tipe === 'video' || b.tipe === 'audio') {
          return { ...b, ...patch } as MateriBlok
        }
        return b
      }),
    }))
  }

  /** Cetak draf yang sedang diedit (termasuk perubahan yang belum disimpan). */
  async function cetakDraf() {
    setError('')
    try {
      await cetakMateriPdf({
        judul: meta.judul || 'Materi',
        mapel,
        kelas: kelas,
        bab: meta.bab || undefined,
        deskripsi: meta.deskripsi || undefined,
        tp: tpTerpilih ? `TP ${tpTerpilih.nomorTp}. ${tpTerpilih.namaTp}` : undefined,
        halaman,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyiapkan PDF.')
    }
  }

  function tambahBlokTeks() {
    if (!aktif) return
    if (aktif.blok.length >= BATAS_BLOK_PER_HALAMAN) {
      setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
      return
    }
    setError('')
    updateAktif((h) => ({
      ...h,
      blok: [...h.blok, { id: idBaru('b'), tipe: 'teks', html: '' }],
    }))
  }

  /** Tambah blok video/audio kosong; unggah/tautan diisi di dalam blok. */
  function tambahBlokMedia(jenis: 'video' | 'audio') {
    if (!aktif) return
    if (aktif.blok.length >= BATAS_BLOK_PER_HALAMAN) {
      setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
      return
    }
    setError('')
    updateAktif((h) => ({
      ...h,
      blok: [
        ...h.blok,
        jenis === 'video'
          ? { id: idBaru('b'), tipe: 'video', sumber: 'unggah', url: '' }
          : { id: idBaru('b'), tipe: 'audio', url: '' },
      ],
    }))
  }

  function mulaiUnggahGambar() {
    if (!aktif) return
    if (aktif.blok.length >= BATAS_BLOK_PER_HALAMAN) {
      setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
      return
    }
    setUnggahUntukBlok(null)
    fileRef.current?.click()
  }

  /**
   * Tempelkan / unggah satu file gambar ke blok.
   * Prioritas target:
   * 1) blok yang dipilih lewat «Unggah file» / «Ganti file» (unggahUntukBlok) atau «Tempel» (targetBlokId)
   * 2) blok gambar kosong pertama (url kosong — sering dari generate AI)
   * 3) blok gambar baru di akhir (jika masih muat)
   */
  const terapkanGambarKeBlok = useCallback(
    (url: string, storagePath: string, alt: string, targetBlokId: string | null) => {
      // Hitung dulu di luar setState agar error validasi bisa di-throw ke pemanggil
      setHalaman((prev) => {
        const idx = typeof aktifIdx === 'number' ? aktifIdx : 0
        const h = prev[idx]
        if (!h) return prev

        let nextBlok = h.blok
        if (targetBlokId) {
          nextBlok = h.blok.map((b) =>
            b.id === targetBlokId && b.tipe === 'gambar'
              ? { ...b, url, storagePath, alt: b.alt || alt }
              : b,
          )
        } else {
          const kosong = h.blok.find((b) => b.tipe === 'gambar' && !(b.url || '').trim())
          if (kosong) {
            nextBlok = h.blok.map((b) =>
              b.id === kosong.id && b.tipe === 'gambar'
                ? { ...b, url, storagePath, alt: b.alt || alt }
                : b,
            )
          } else if (h.blok.length >= BATAS_BLOK_PER_HALAMAN) {
            // Biarkan pemanggil menangkap lewat pengecekan setelah; jangan throw di setState
            return prev
          } else {
            nextBlok = [
              ...h.blok,
              {
                id: idBaru('b'),
                tipe: 'gambar' as const,
                url,
                storagePath,
                alt,
              },
            ]
          }
        }
        return prev.map((pg, i) => (i === idx ? { ...pg, blok: nextBlok } : pg))
      })
    },
    [aktifIdx],
  )

  function bisaTambahBlokGambarBaru(targetId: string | null): boolean {
    if (targetId) return true
    if (!aktif) return false
    const adaKosong = aktif.blok.some((b) => b.tipe === 'gambar' && !(b.url || '').trim())
    if (adaKosong) return true
    return aktif.blok.length < BATAS_BLOK_PER_HALAMAN
  }

  /**
   * Dialog pilih file ditutup tanpa memilih → lepas target blok.
   * Tanpa ini unggahUntukBlok tertinggal dan salah sasaran di aksi berikutnya.
   */
  useEffect(() => {
    if (mode !== 'edit') return
    const el = fileRef.current
    if (!el) return
    const onCancel = () => setUnggahUntukBlok(null)
    el.addEventListener('cancel', onCancel)
    return () => el.removeEventListener('cancel', onCancel)
  }, [mode])

  /**
   * Tombol «Tempel» pada satu blok gambar: baca gambar dari clipboard (Clipboard API).
   * Bila peramban tidak mendukung / izin ditolak → blok ditandai «siap tempel» dan
   * guru diminta menekan Ctrl+V (listener paste global di bawah).
   */
  async function tempelKeBlok(blokId: string) {
    setError('')
    setInfoImpor('')
    setBlokSiapTempel(null)
    setBusy(true)
    try {
      let file: File | null = null
      try {
        file = await ambilGambarDariClipboardApi()
      } catch {
        // Clipboard API tak tersedia / ditolak: arahkan ke Ctrl+V pada blok ini.
        setBlokSiapTempel(blokId)
        return
      }
      if (!file) {
        setError('Clipboard tidak berisi gambar. Salin gambar dulu (screenshot atau «Salin gambar»), lalu klik Tempel.')
        return
      }
      const { url, storagePath } = await unggahGambarHalaman(kelas, file)
      const alt = `tempel-${Date.now()}`
      terapkanGambarKeBlok(url, storagePath, alt, blokId)
      setInfoImpor('Gambar dari clipboard berhasil ditempel.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menempel gambar dari clipboard.')
    } finally {
      setBusy(false)
    }
  }

  async function onFileGambar(file: File | null) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Hanya file gambar yang diizinkan (JPG, PNG, WebP, GIF).')
      return
    }
    const targetId = unggahUntukBlok
    if (!bisaTambahBlokGambarBaru(targetId)) {
      setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
      return
    }
    setBusy(true)
    setError('')
    try {
      const { url, storagePath } = await unggahGambarHalaman(kelas, file)
      const alt = (file.name || 'gambar').replace(/\.[^.]+$/, '').slice(0, 80) || 'gambar'
      terapkanGambarKeBlok(url, storagePath, alt, targetId)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengunggah gambar.')
    } finally {
      setBusy(false)
      setUnggahUntukBlok(null)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  /**
   * Tempel gambar dari clipboard (Ctrl+V / Cmd+V / tempel di HP).
   * Mengambil item image/*; teks tetap dibiarkan ke input/textarea yang fokus
   * kecuali clipboard memuat gambar (maka gambar diprioritaskan).
   * ANTIREGRESI §Materi.TempelGambar
   */
  useEffect(() => {
    if (mode !== 'edit') return

    async function onPaste(e: ClipboardEvent) {
      if (busy || busyAi || busyGambarId) return
      const dt = e.clipboardData
      if (!dt) return

      const files: File[] = []
      if (dt.items && dt.items.length > 0) {
        for (let i = 0; i < dt.items.length; i++) {
          const it = dt.items[i]
          if (it.kind === 'file' && it.type.startsWith('image/')) {
            const f = it.getAsFile()
            if (f) files.push(f)
          }
        }
      }
      if (files.length === 0 && dt.files && dt.files.length > 0) {
        for (let i = 0; i < dt.files.length; i++) {
          const f = dt.files[i]
          if (f && f.type.startsWith('image/')) files.push(f)
        }
      }
      if (files.length === 0) return

      const targetEl = e.target as HTMLElement | null
      if (targetEl?.closest?.('input[type="file"]')) return

      e.preventDefault()
      e.stopPropagation()

      if (!aktif) {
        setError('Pilih halaman dulu sebelum menempel gambar.')
        return
      }

      if (!bisaTambahBlokGambarBaru(blokSiapTempel) && files.length === 1) {
        setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
        return
      }

      setBusy(true)
      setError('')
      const targetId = blokSiapTempel
      let berhasil = 0
      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i]
          const pakaiTarget = i === 0 ? targetId : null
          // Setelah gambar pertama, target selalu null → butuh slot kosong atau ruang blok baru
          if (i > 0) {
            // Approksimasi: setelah beberapa tempel, cek panjang di state bisa basi;
            // unggahGambarHalaman tetap dijalankan; terapkan diam jika penuh.
          }
          const { url, storagePath } = await unggahGambarHalaman(kelas, file)
          const baseName =
            file.name && file.name !== 'image.png' ? file.name : `tempel-${Date.now()}-${i + 1}`
          const alt = baseName.replace(/\.[^.]+$/, '').slice(0, 80) || 'gambar'
          terapkanGambarKeBlok(url, storagePath, alt, pakaiTarget)
          berhasil += 1
        }
        setInfoImpor(
          berhasil === 1
            ? 'Gambar dari clipboard berhasil ditempel.'
            : `${berhasil} gambar dari clipboard berhasil ditempel.`,
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal menempel gambar dari clipboard.')
      } finally {
        setBusy(false)
        setBlokSiapTempel(null)
      }
    }

    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [
    mode,
    busy,
    busyAi,
    busyGambarId,
    aktif,
    blokSiapTempel,
    kelas,
    terapkanGambarKeBlok,
  ])

  function hapusBlok(blokId: string) {
    updateAktif((h) => {
      const next = h.blok.filter((b) => b.id !== blokId)
      if (next.length === 0) {
        return { ...h, blok: [{ id: idBaru('b'), tipe: 'teks', html: '' }] }
      }
      return { ...h, blok: next }
    })
  }

  function pindahBlok(blokId: string, arah: -1 | 1) {
    updateAktif((h) => {
      const i = h.blok.findIndex((b) => b.id === blokId)
      if (i < 0) return h
      const j = i + arah
      if (j < 0 || j >= h.blok.length) return h
      const next = [...h.blok]
      const tmp = next[i]
      next[i] = next[j]
      next[j] = tmp
      return { ...h, blok: next }
    })
  }

  async function generateHalamanAi() {
    if (!bolehAi) return
    setBusyAi(true)
    setError('')
    try {
      const tp = tpTerpilihList[0] ?? tpList.find((t) => meta.tpIds.includes(t.id))
      const draf = await generateMateriHalamanAi({
        mapel,
        kelas,
        tpNama: tp?.namaTp,
        tpNomor: tp?.nomorTp,
        judulMateri: meta.judul || undefined,
        deskripsiMateri: meta.deskripsi || undefined,
        indeksHalaman: aktifIdx,
        totalHalaman: halaman.length,
        judulHalamanSaatIni: aktif?.judul || undefined,
        petunjukGuru: petunjukAi.trim() || undefined,
        halamanSebelumnya: ringkasHalamanSebelumnya(halaman, aktifIdx),
        isiMeta: aktifIdx === 0 && !meta.judul.trim(),
      })
      const { judul, blok, petunjukGambarMenunggu } = drafKeBlokEditor(draf)
      setHalaman((prev) =>
        prev.map((h, i) =>
          i === aktifIdx
            ? {
                ...h,
                judul: judul || h.judul,
                blok,
              }
            : h,
        ),
      )
      if (draf.judulMateri?.trim()) {
        setMeta((m) => ({ ...m, judul: m.judul.trim() ? m.judul : draf.judulMateri! }))
      }
      if (draf.deskripsiMateri?.trim()) {
        setMeta((m) => ({
          ...m,
          deskripsi: m.deskripsi.trim() ? m.deskripsi : draf.deskripsiMateri!,
        }))
      }
      // Hanya blok dengan elemen yang tak bisa ditampung Visual (dl/dt/dd, caption) → mode HTML
      setModeHtmlBlok((m) => {
        const next = { ...m }
        for (const b of blok) {
          if (b.tipe === 'teks' && materiTakBisaVisual(b.html)) next[b.id] = true
        }
        return next
      })
      if (petunjukGambarMenunggu.length > 0) {
        setError(
          `Teks halaman ${aktifIdx + 1} diisi AI. ${petunjukGambarMenunggu.length} blok gambar punya petunjuk — klik «Generate gambar AI» di blok tersebut (tidak menulis ulang teks).`,
        )
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal generate materi AI.')
    } finally {
      setBusyAi(false)
    }
  }


  async function generateGambarBlok(blokId: string) {
    if (!bolehAi || !aktif) return
    const b = aktif.blok.find((x) => x.id === blokId)
    if (!b || b.tipe !== 'gambar') return
    const petunjuk = (b.petunjukGambar || '').trim()
    if (!petunjuk) {
      setError('Isi petunjuk gambar dulu sebelum generate AI.')
      return
    }
    setBusyGambarId(blokId)
    setError('')
    try {
      const konteks = ringkasHalamanUntukAi(aktif).ringkasan
      const { url, storagePath } = await generateDanSimpanIlustrasiMateri({
        kelas,
        mapel,
        petunjukGambar: petunjuk,
        konteksHalaman: konteks,
        caption: b.caption,
      })
      // hapus storage lama bila diganti
      const pathLama = b.storagePath
      updateBlok(blokId, { url, storagePath, petunjukGambar: petunjuk } as Partial<MateriBlok>)
      if (pathLama && pathLama !== storagePath) {
        // cleanup non-blocking via bersihkan saat simpan
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal generate gambar AI.')
    } finally {
      setBusyGambarId(null)
    }
  }

  function tambahBlokGambarAi() {
    if (!aktif) return
    if (aktif.blok.length >= BATAS_BLOK_PER_HALAMAN) {
      setError(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
      return
    }
    const id = idBaru('b')
    setHalaman((prev) =>
      prev.map((h, i) =>
        i === aktifIdx
          ? {
              ...h,
              blok: [
                ...h.blok,
                { id, tipe: 'gambar' as const, url: '', petunjukGambar: '' },
              ],
            }
          : h,
      ),
    )
  }


  function unduhTemplateHalaman() {
    const tps = tpTerpilihList.length ? tpTerpilihList : tpTerpilih ? [tpTerpilih] : []
    const isi = buatTemplateMateriHalamanJson(mapel, tps.length ? tps : null, {
      judul: meta.judul.trim() || undefined,
      judulHalaman: aktif?.judul?.trim() || undefined,
    })
    const slugTp =
      tps.length > 1
        ? `TP${tps.map((t) => t.nomorTp).join('-')}`
        : tps[0]
          ? `TP${tps[0].nomorTp}`
          : 'tanpa-tp'
    const nama = `template-satu-halaman-${mapel.replace(/\s+/g, '-')}-${slugTp}.json`
    unduhTeksSebagaiFile(nama, isi, 'application/json')
    setInfoImpor(
      tps.length > 1
        ? `Template multi-TP diunduh (${tps.map((t) => 'TP ' + t.nomorTp).join(', ')}). Satu file = satu halaman; metadata memuat semua TP terpilih.`
        : 'Template satu halaman diunduh (beberapa blok teks + gambar). Isi sesuai kompleksitas materi, lalu impor. Untuk halaman berikutnya, unduh/salin template lagi.',
    )
  }

  function eksporHalamanAktif() {
    if (!aktif) return
    const isi = eksporSatuHalamanKeJson(
      {
        mapel,
        judul: meta.judul,
        deskripsi: meta.deskripsi,
        bab: meta.bab,
        tpId: tpTerpilih?.id || undefined,
        tpNomor: tpTerpilih?.nomorTp,
        tpNama: tpTerpilih?.namaTp,
      },
      aktif,
      { indeks: aktifIdx },
    )
    const slug = (aktif.judul || meta.judul || `halaman-${aktifIdx + 1}`)
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 40)
    unduhTeksSebagaiFile(
      `halaman-${mapel.replace(/\s+/g, '-')}-${slug || aktifIdx + 1}.json`,
      isi,
      'application/json',
    )
    setInfoImpor(`Halaman ${aktifIdx + 1} diekspor (satu halaman).`)
  }

  async function onFileImporHalaman(file: File | null) {
    if (!file) return
    setError('')
    setInfoImpor('')
    try {
      const teks = await file.text()
      const hasil = parseJsonMateriHalaman(teks)
      const peringatan = [
        ...hasil.peringatan,
        ...peringatanMetadataMateri(hasil.metadata, mapel, tpTerpilih || null),
      ]
      if (!hasil.halaman) {
        setError(hasil.galat.length ? hasil.galat.join(' ') : 'Tidak ada halaman valid di file.')
        return
      }
      if (hasil.galat.length) {
        // Galat parsial blok: halaman tetap diimpor, tetapi blok yang dilewati harus
        // tampil paling depan (jangan tertimbun peringatan lain).
        peringatan.unshift(...hasil.galat.slice(0, 3).map((g) => `Dilewati — ${g}`))
      }

      // Meta kosong saja yang diisi dari file
      setMeta((m) => {
        let tpIds = [...m.tpIds]
        if (tpIds.length === 0 && Array.isArray(hasil.metadata.tpIds) && hasil.metadata.tpIds.length) {
          tpIds = hasil.metadata.tpIds.filter((id) => tpList.some((t) => t.id === id))
          if (!tpIds.length && hasil.metadata.tujuanPembelajaran) {
            for (const t of hasil.metadata.tujuanPembelajaran) {
              const hit =
                (t.id && tpList.find((x) => x.id === t.id)) ||
                (t.nomor != null && tpList.find((x) => x.nomorTp === t.nomor))
              if (hit && !tpIds.includes(hit.id)) tpIds.push(hit.id)
            }
          }
        }
        if (tpIds.length === 0) {
          if (hasil.metadata.tpId && tpList.some((t) => t.id === hasil.metadata.tpId)) {
            tpIds = [hasil.metadata.tpId]
          } else if (typeof hasil.metadata.tpNomor === 'number') {
            const hit = tpList.find((t) => t.nomorTp === hasil.metadata.tpNomor)
            if (hit) tpIds = [hit.id]
          } else if (hasil.metadata.tpNama) {
            const nama = hasil.metadata.tpNama.trim().toLowerCase()
            const hit = tpList.find((t) => (t.namaTp || '').trim().toLowerCase() === nama)
            if (hit) tpIds = [hit.id]
          }
        }
        return {
          judul: m.judul.trim() ? m.judul : hasil.metadata.judul || m.judul,
          deskripsi: m.deskripsi.trim() ? m.deskripsi : hasil.metadata.deskripsi || m.deskripsi,
          bab: m.bab.trim() ? m.bab : hasil.metadata.bab || m.bab,
          tpIds,
        }
      })

      let baru: MateriHalaman = { ...hasil.halaman, urutan: 0 }

      // Gambar tertanam (data URI base64) → unggah ke Storage supaya dokumen materi tetap kecil.
      const adaDataUri = baru.blok.some((b) => b.tipe === 'gambar' && adalahDataUriGambar(b.url))
      if (adaDataUri) {
        const blokBaru: MateriBlok[] = []
        let nomor = 0
        for (const b of baru.blok) {
          if (b.tipe === 'gambar' && adalahDataUriGambar(b.url)) {
            nomor += 1
            setInfoImpor(`Mengunggah gambar tertanam ${nomor}…`)
            try {
              const ext = /^data:image\/svg/i.test(b.url) ? 'svg' : /^data:image\/jpe?g/i.test(b.url) ? 'jpg' : 'png'
              const { url, storagePath } = await unggahDataUrlHalaman(
                kelas,
                b.url,
                `impor-${nomor}.${ext}`,
              )
              blokBaru.push({ ...b, url, storagePath })
            } catch (err) {
              // Gagal unggah: kosongkan url (placeholder) tapi pertahankan blok & petunjuk.
              peringatan.unshift(
                `Gambar tertanam di blok ${blokBaru.length + 1} gagal diunggah (${err instanceof Error ? err.message : 'galat tak dikenal'}). Blok dibiarkan kosong — unggah gambar secara manual.`,
              )
              blokBaru.push({ ...b, url: '' })
            }
          } else {
            blokBaru.push(b)
          }
        }
        baru = { ...baru, blok: blokBaru }
      }

      if (modeImpor === 'ganti-aktif') {
        setHalaman((prev) =>
          prev.map((h, i) =>
            i === aktifIdx ? { ...baru, id: h.id || baru.id, urutan: i } : h,
          ),
        )
        setInfoImpor(
          [
            `Halaman ${aktifIdx + 1} diganti (${baru.blok.length} blok).`,
            peringatan.slice(0, 4).join(' '),
          ]
            .filter(Boolean)
            .join(' '),
        )
      } else {
        if (halaman.length >= BATAS_HALAMAN_PER_MATERI) {
          setError(`Sudah mencapai batas ${BATAS_HALAMAN_PER_MATERI} halaman.`)
          return
        }
        const idxBaru = halaman.length
        setHalaman((prev) => [...prev, { ...baru, urutan: prev.length }])
        setAktifIdx(idxBaru)
        setInfoImpor(
          [
            `Halaman baru ditambahkan sebagai halaman ${idxBaru + 1} (${baru.blok.length} blok).`,
            peringatan.slice(0, 4).join(' '),
          ]
            .filter(Boolean)
            .join(' '),
        )
      }
      setPanelHalaman(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membaca file impor.')
    } finally {
      if (importRef.current) importRef.current.value = ''
    }
  }

  async function simpan() {

    setBusy(true)
    setError('')
    try {
      if (!mapel || mapel === 'Wali kelas') {
        throw new Error('Pilih ruang kelas dengan mata pelajaran yang valid.')
      }
      if (!meta.judul.trim()) {
        setLangkah('identitas')
        throw new Error('Judul wajib diisi.')
      }
      const ordered = [...tpTerpilihList]
      const tp = ordered[0]
      // TP opsional — materi tanpa TP diizinkan (ANTIREGRESI §Materi.TanpaTp)

      const payload = {
        kelas,
        mapel,
        judul: meta.judul,
        deskripsi: meta.deskripsi || undefined,
        bab: meta.bab || undefined,
        tpId: tp?.id,
        tpNomor: tp?.nomorTp,
        tpNama: tp?.namaTp,
        tpIds: ordered.map((t) => t.id),
        namaGuru,
        halaman,
        ...(lombaId ? { lombaId } : {}),
      }

      if (materiAwal?.id) {
        await simpanMateriHalaman(materiAwal.id, payload)
        await bersihkanGambarYatim(materiAwal.halaman, halaman)
      } else {
        await tambahMateriHalaman(payload)
      }
      onSelesai()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  const pratinjauMateri: MateriLms = useMemo(
    () => ({
      id: materiAwal?.id || 'preview',
      kelas,
      mapel,
      judul: meta.judul || 'Pratinjau',
      deskripsi: meta.deskripsi,
      jenis: 'halaman',
      halaman,
      urutan: 0,
      dibuatOleh: '',
      tpId: tpTerpilih?.id,
      tpIds: meta.tpIds,
    }),
    [materiAwal?.id, kelas, mapel, meta, halaman, tpTerpilih],
  )

  const maxMb = Math.round(BATAS_UKURAN.gambarHalaman / (1024 * 1024))

  if (mode === 'pratinjau') {
    return (
      <div className="mh-shell">
        <div className="mh-topbar">
          <button type="button" className="lms-btn-ghost" onClick={() => setMode('edit')}>
            ← Kembali edit
          </button>
          <span className="mh-topbar-label">Pratinjau siswa</span>
        </div>
        <MateriHalamanViewer materi={pratinjauMateri} mode="guru" />
      </div>
    )
  }

  return (
    <div className={`mh-shell ${panelHalaman ? 'mh-shell--side-on' : 'mh-shell--side-off'}`}>
      {/* ── Bilah atas tetap ── */}
      <header className="mh-topbar">
        <div className="mh-topbar-left">
          <button type="button" className="lms-btn-ghost" onClick={onBatal} disabled={busy}>
            Batal
          </button>
          <button
            type="button"
            className={`mh-icon-btn ${panelHalaman ? 'mh-icon-btn--on' : ''}`}
            aria-pressed={panelHalaman}
            aria-label={panelHalaman ? 'Sembunyikan daftar halaman' : 'Tampilkan daftar halaman'}
            title={panelHalaman ? 'Sembunyikan daftar halaman' : 'Daftar halaman'}
            onClick={() => setPanelHalaman((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <rect x="3" y="4" width="7" height="16" rx="1.5" />
              <path d="M14 7h7M14 12h7M14 17h5" />
            </svg>
          </button>
          <button
            type="button"
            className={`mh-icon-btn ${langkah === 'identitas' ? 'mh-icon-btn--on' : ''} ${!metaLengkap ? 'mh-icon-btn--warn' : ''}`}
            aria-pressed={langkah === 'identitas'}
            aria-label={langkah === 'identitas' ? 'Kembali ke isi halaman' : 'Identitas materi'}
            title={
              !metaLengkap
                ? 'Identitas materi (judul wajib diisi)'
                : langkah === 'identitas'
                  ? 'Kembali ke isi halaman'
                  : 'Ubah identitas materi'
            }
            onClick={() => setLangkah((v) => (v === 'identitas' ? 'isi' : 'identitas'))}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
            </svg>
            {!metaLengkap && <span className="mh-dot-warn" aria-hidden />}
          </button>
          <div className="mh-topbar-title-wrap">
            <span className="mh-topbar-kicker">{materiAwal ? 'Edit materi' : 'Materi baru'}</span>
            <span className="mh-topbar-title" title={meta.judul || undefined}>
              {meta.judul.trim() || (langkah === 'identitas' ? 'Isi judul di langkah Identitas' : 'Tanpa judul')}
            </span>
          </div>
        </div>
        <div className="mh-topbar-right">
          <span className="mh-page-pill" title="Halaman aktif">
            {aktifIdx + 1}/{halaman.length}
          </span>
          {tpTerpilih && (
            <span className="mh-tp-chip" title={tpTerpilih.namaTp}>
              TP {tpTerpilih.nomorTp}
            </span>
          )}
          <button
            type="button"
            className={`lms-btn-secondary ${panelImpor ? 'mh-btn-on' : ''}`}
            onClick={() => {
              setPanelImpor((v) => !v)
              setInfoImpor('')
            }}
            disabled={busy}
            title="Unduh template atau impor halaman dari JSON"
          >
            Template / Impor
          </button>
          <button
            type="button"
            className="lms-btn-secondary"
            onClick={() => void cetakDraf()}
            disabled={busy}
            title="Cetak / simpan draf materi ini sebagai PDF untuk dipakai offline"
          >
            PDF
          </button>
          <button
            type="button"
            className="lms-btn-secondary"
            onClick={() => setMode('pratinjau')}
            disabled={busy}
          >
            Pratinjau
          </button>
          <button
            type="button"
            className="lms-btn-primary"
            onClick={() => void simpan()}
            disabled={busy}
          >
            {busy ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </header>

      {error && (
        <div className="mh-error" role="alert">
          {error}
        </div>
      )}

      {infoImpor && (
        <div className="mh-info" role="status">
          {infoImpor}
        </div>
      )}

      <nav className="mh-stepper" aria-label="Langkah pembuatan materi">
        <button
          type="button"
          className={`mh-step ${langkah === 'identitas' ? 'mh-step--on' : metaLengkap ? 'mh-step--done' : ''}`}
          onClick={() => setLangkah('identitas')}
        >
          <span className="mh-step-num">1</span>
          <span className="mh-step-label">
            <strong>Identitas</strong>
            <em>Judul, bab, TP</em>
          </span>
        </button>
        <span className="mh-step-garis" aria-hidden />
        <button
          type="button"
          className={`mh-step ${langkah === 'isi' ? 'mh-step--on' : ''}`}
          onClick={() => {
            if (!metaLengkap) {
              setError('Isi judul materi dulu sebelum menulis isi halaman.')
              setLangkah('identitas')
              return
            }
            setError('')
            setLangkah('isi')
          }}
        >
          <span className="mh-step-num">2</span>
          <span className="mh-step-label">
            <strong>Isi halaman</strong>
            <em>Teks, gambar, media</em>
          </span>
        </button>
      </nav>

      {panelImpor && (
        <section className="mh-impor-panel" aria-label="Template dan impor halaman">
          <div className="mh-impor-panel-head">
            <h3 className="mh-meta-panel-title">Template &amp; impor halaman</h3>
            <button type="button" className="mh-link-btn" onClick={() => setPanelImpor(false)}>
              Sembunyikan
            </button>
          </div>
          <p className="mh-impor-lead">
            Satu file JSON = <strong>satu halaman</strong> dengan beberapa blok teks/gambar sesuai
            kompleksitas materi. Halaman berikutnya: unduh template lagi, isi, impor satu per satu.
            Isi <code>petunjukGambar</code> panjang (3–6 kalimat) agar ilustrasi AI konsisten.
          </p>
          <div className="mh-impor-actions">
            <button type="button" className="lms-btn-secondary" onClick={unduhTemplateHalaman} disabled={busy}>
              Unduh template 1 halaman
            </button>
            <button type="button" className="lms-btn-secondary" onClick={eksporHalamanAktif} disabled={busy}>
              Ekspor halaman aktif
            </button>
          </div>
          <div className="mh-impor-mode">
            <span className="text-xs font-semibold text-slate-700">Mode impor</span>
            <label className="mh-impor-radio">
              <input
                type="radio"
                name="mode-impor-halaman"
                checked={modeImpor === 'tambah'}
                onChange={() => setModeImpor('tambah')}
              />
              Tambah sebagai halaman baru
            </label>
            <label className="mh-impor-radio">
              <input
                type="radio"
                name="mode-impor-halaman"
                checked={modeImpor === 'ganti-aktif'}
                onChange={() => setModeImpor('ganti-aktif')}
              />
              Ganti halaman aktif
            </label>
          </div>
          <div className="mh-impor-file">
            <button
              type="button"
              className="lms-btn-primary"
              disabled={busy}
              onClick={() => importRef.current?.click()}
            >
              Pilih file JSON…
            </button>
            <span className="mh-hint">.json · tepat 1 halaman · multi-halaman ditolak</span>
          </div>
        </section>
      )}

      {/* ── Panel meta (bisa dilipat) ── */}
      {langkah === 'identitas' && (
        <section className="mh-meta-panel mh-meta-panel--langkah" aria-label="Identitas materi">
          <div className="mh-meta-panel-head">
            <div>
              <h3 className="mh-meta-panel-title">Identitas materi</h3>
              <p className="mh-meta-lead">
                Isi judul dulu agar materi mudah dikenali. Tujuan Pembelajaran opsional —
                bisa dipilih lebih dari satu atau dibiarkan kosong.
              </p>
            </div>
          </div>
          <div className="mh-meta">
            <label className="materi-field">
              <span>
                Judul materi <span className="text-red-600">*</span>
              </span>
              <input
                required
                value={meta.judul}
                onChange={(e) => setMeta((m) => ({ ...m, judul: e.target.value }))}
                placeholder="Contoh: Perkalian 2 angka"
              />
            </label>
            <label className="materi-field">
              <span>Bab / unit (opsional)</span>
              <input
                value={meta.bab}
                onChange={(e) => setMeta((m) => ({ ...m, bab: e.target.value }))}
                placeholder="Otomatis dari TP bila kosong"
              />
            </label>
            <label className="materi-field materi-field--full">
              <span>Deskripsi singkat (opsional)</span>
              <textarea
                rows={2}
                value={meta.deskripsi}
                onChange={(e) => setMeta((m) => ({ ...m, deskripsi: e.target.value }))}
                placeholder="Petunjuk untuk siswa"
              />
            </label>
            {!lombaId && (
            <div className="materi-tp-block materi-field--full">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-semibold text-slate-800">
                  Tujuan Pembelajaran{' '}
                  <span className="font-normal text-slate-500 text-[11px]">(opsional, boleh lebih dari satu)</span>
                </span>
                {tpTerpilihList.length > 0 && (
                  <span className="text-[11px] font-medium text-emerald-700">
                    {tpTerpilihList.length} dipilih
                  </span>
                )}
              </div>
              {tpTerpilihList.length > 0 && (
                <div className="mh-tp-chips" aria-label="TP terpilih">
                  {tpTerpilihList.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="mh-tp-chip-on"
                      title={t.namaTp}
                      onClick={() =>
                        setMeta((m) => ({
                          ...m,
                          tpIds: m.tpIds.filter((id) => id !== t.id),
                        }))
                      }
                    >
                      TP {t.nomorTp}
                      <span aria-hidden>×</span>
                    </button>
                  ))}
                </div>
              )}
              {tpList.length === 0 ? (
                <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] text-sky-900">
                  Belum ada TP di Penilaian untuk <strong>{mapel}</strong> · {kelas}. Materi tetap bisa disimpan tanpa TP.
                </div>
              ) : (
                <>
                  <input
                    type="search"
                    className="mh-tp-cari"
                    value={cariTp}
                    onChange={(e) => setCariTp(e.target.value)}
                    placeholder="Cari nomor atau nama TP…"
                    aria-label="Cari Tujuan Pembelajaran"
                  />
                <div
                  role="listbox"
                  aria-multiselectable="true"
                  aria-label="Pilih Tujuan Pembelajaran (boleh lebih dari satu)"
                  className="materi-tp-list"
                >
                  {tpTampil.length === 0 ? (
                    <p className="mh-tp-kosong">Tidak ada TP yang cocok dengan pencarian.</p>
                  ) : (
                  tpTampil.map((t) => {
                    const on = meta.tpIds.includes(t.id)
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="option"
                        aria-selected={on}
                        className={`materi-tp-item ${on ? 'materi-tp-item--on' : ''}`}
                        onClick={() =>
                          setMeta((m) => ({
                            ...m,
                            tpIds: m.tpIds.includes(t.id)
                              ? m.tpIds.filter((id) => id !== t.id)
                              : [...m.tpIds, t.id],
                          }))
                        }
                      >
                        <span className={`materi-tp-num ${on ? 'materi-tp-num--on' : ''}`}>
                          {t.nomorTp}
                        </span>
                        <span className="text-left text-[12px] leading-snug">{t.namaTp}</span>
                      </button>
                    )
                  })
                  )}
                </div>
                </>
              )}
            </div>
            )}
          </div>
          <div className="mh-meta-panel-foot">
            <button
              type="button"
              className="lms-btn-primary"
              disabled={!metaLengkap}
              onClick={() => {
                if (!metaLengkap) {
                  setError('Judul materi wajib diisi.')
                  return
                }
                setError('')
                setLangkah('isi')
              }}
            >
              Lanjut tulis isi halaman →
            </button>
            {!metaLengkap && (
              <span className="mh-hint">Judul wajib diisi sebelum lanjut.</span>
            )}
          </div>
        </section>
      )}

      {/* ── Badan: sidepanel + kanvas (hanya langkah isi) ── */}
      {langkah === 'isi' && (
      <div className="mh-body">
        {panelHalaman && (
          <aside className="mh-sidebar" aria-label="Daftar halaman">
            <div className="mh-sidebar-head">
              <span className="text-xs font-semibold text-slate-800">Halaman</span>
              <div className="flex items-center gap-1">
                <button type="button" className="mh-side-add" onClick={tambahHalaman} disabled={busy}>
                  + Tambah
                </button>
                <button
                  type="button"
                  className="mh-side-hide"
                  title="Sembunyikan panel"
                  aria-label="Sembunyikan daftar halaman"
                  onClick={() => setPanelHalaman(false)}
                >
                  «
                </button>
              </div>
            </div>
            <ul className="mh-page-list">
              {halaman.map((h, i) => (
                <li key={h.id}>
                  <button
                    type="button"
                    className={`mh-page-item ${i === aktifIdx ? 'mh-page-item--on' : ''}`}
                    onClick={() => setAktifIdx(i)}
                  >
                    <span className="mh-page-num">{i + 1}</span>
                    <span className="mh-page-label">{h.judul?.trim() || `Halaman ${i + 1}`}</span>
                  </button>
                  <div className="mh-page-actions">
                    <button type="button" title="Naik" disabled={i === 0} onClick={() => pindahHalaman(i, -1)}>
                      ↑
                    </button>
                    <button
                      type="button"
                      title="Turun"
                      disabled={i >= halaman.length - 1}
                      onClick={() => pindahHalaman(i, 1)}
                    >
                      ↓
                    </button>
                    <button type="button" title="Hapus" onClick={() => hapusHalaman(i)}>
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <p className="mh-hint">
              {halaman.length}/{BATAS_HALAMAN_PER_MATERI} halaman
            </p>
          </aside>
        )}

        <section className="mh-canvas mh-canvas--dokumen">
          {!panelHalaman && (
            <button
              type="button"
              className="mh-reopen-side"
              onClick={() => setPanelHalaman(true)}
            >
              » Halaman ({aktifIdx + 1}/{halaman.length})
            </button>
          )}

          {aktif && (
            <div className="mh-kertas">
              <div className="mh-kertas-kepala">
                <div className="mh-kertas-meta">
                  <span className="mh-kertas-hal">Halaman {aktifIdx + 1}</span>
                  <span className="mh-kertas-dari">dari {halaman.length}</span>
                </div>
                {bolehAi && (
                  <button
                    type="button"
                    className={`mh-kertas-ai${panelAi ? ' mh-kertas-ai--on' : ''}`}
                    aria-expanded={panelAi}
                    onClick={() => setPanelAi((v) => !v)}
                  >
                    Bantuan AI
                  </button>
                )}
              </div>

              <input
                className="mh-kertas-judul"
                value={aktif.judul || ''}
                onChange={(e) => setJudulHalaman(e.target.value)}
                placeholder={`Judul halaman ${aktifIdx + 1} (opsional)`}
                aria-label="Judul halaman"
              />

              {bolehAi && panelAi && (
                <div className="mh-ai-bar mh-ai-bar--dalam" aria-label={`Bantuan AI untuk halaman ${aktifIdx + 1}`}>
                  <p className="mh-ai-bar-help">
                    AI hanya mengisi <strong>halaman ini</strong>. Teks dan gambar digenerate terpisah.
                    Hasil bisa diedit.
                  </p>
                  <label className="materi-field mh-ai-petunjuk">
                    <span>Petunjuk (opsional)</span>
                    <input
                      value={petunjukAi}
                      onChange={(e) => setPetunjukAi(e.target.value)}
                      placeholder="Contoh: fokus contoh luas, pakai tabel, sertakan rumus"
                      disabled={busyAi}
                    />
                  </label>
                  <div className="mh-ai-bar-actions">
                    <button
                      type="button"
                      className="lms-btn-primary"
                      disabled={busyAi || busy || !!busyGambarId}
                      onClick={() => void generateHalamanAi()}
                    >
                      {busyAi ? 'AI menulis…' : 'Generate teks'}
                    </button>
                    <button
                      type="button"
                      className="lms-btn-secondary"
                      disabled={busyAi || busy || !!busyGambarId}
                      onClick={tambahBlokGambarAi}
                    >
                      + Blok gambar AI
                    </button>
                  </div>
                </div>
              )}

              {halamanTanpaIsi(aktif) && (
                <div className="mh-kosong-halaman">
                  <p className="mh-kosong-judul">Halaman masih kosong</p>
                  <p className="mh-kosong-sub">
                    Ketik di kotak teks di bawah, atau tambah gambar / media. Tombol AI di kanan atas opsional.
                  </p>
                  <div className="mh-kosong-aksi">
                    <button type="button" className="mh-kosong-btn" onClick={mulaiUnggahGambar} disabled={busy}>
                      <strong>Tambah gambar</strong>
                      <span>JPG, PNG, WebP</span>
                    </button>
                    <button type="button" className="mh-kosong-btn" onClick={() => tambahBlokMedia('video')} disabled={busy}>
                      <strong>Tambah video</strong>
                      <span>Tautan atau unggah</span>
                    </button>
                    {bolehAi && (
                      <button
                        type="button"
                        className="mh-kosong-btn"
                        disabled={busyAi || busy}
                        onClick={() => setPanelAi(true)}
                      >
                        <strong>Bantuan AI</strong>
                        <span>Buka panel AI</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="mh-blok-list mh-blok-list--dokumen">
                {aktif.blok.map((b, bi) => (
                  <div
                    key={b.id}
                    className={`mh-blok-card mh-blok-card--dokumen ${blokSiapTempel === b.id ? 'mh-blok-card--tempel' : ''}`}
                  >
                    <div className="mh-blok-card-head">
                      <span className="mh-blok-tipe">
                        {b.tipe === 'teks' ? 'Teks' : b.tipe === 'gambar' ? 'Gambar' : b.tipe === 'video' ? 'Video' : 'Audio'}
                        <em>{bi + 1}</em>
                      </span>
                      <div className="mh-blok-card-actions">
                        <button type="button" disabled={bi === 0} onClick={() => pindahBlok(b.id, -1)} title="Naik">
                          ↑
                        </button>
                        <button
                          type="button"
                          disabled={bi >= aktif.blok.length - 1}
                          onClick={() => pindahBlok(b.id, 1)}
                          title="Turun"
                        >
                          ↓
                        </button>
                        <button type="button" onClick={() => hapusBlok(b.id)} title="Hapus blok">
                          Hapus
                        </button>
                      </div>
                    </div>
                    {b.tipe === 'teks' ? (
                      <div className="mh-teks-edit">
                        <div className="mh-mode-toggle" role="group" aria-label="Mode sunting teks">
                          <button
                            type="button"
                            className={!modeHtmlBlok[b.id] ? 'mh-mode-on' : ''}
                            aria-pressed={!modeHtmlBlok[b.id]}
                            title="Tampilan sama dengan yang dibaca siswa"
                            onClick={() => {
                              const bersihSekarang = bersihHtmlMateri(b.html)
                              if (
                                materiTakBisaVisual(bersihSekarang) &&
                                !confirm(
                                  'Blok ini memuat daftar definisi (dl/dt/dd) atau keterangan tabel (caption) yang belum didukung mode Visual. Jika dilanjutkan, bagian itu berubah menjadi paragraf/sel biasa. Lanjutkan ke mode Visual?',
                                )
                              ) {
                                return
                              }
                              setModeHtmlBlok((m) => ({ ...m, [b.id]: false }))
                            }}
                          >
                            Visual
                          </button>
                          <button
                            type="button"
                            className={modeHtmlBlok[b.id] ? 'mh-mode-on' : ''}
                            aria-pressed={!!modeHtmlBlok[b.id]}
                            onClick={() =>
                              setModeHtmlBlok((m) => ({ ...m, [b.id]: true }))
                            }
                          >
                            HTML / tabel
                          </button>
                        </div>
                        {modeHtmlBlok[b.id] ? (
                          <>
                            <textarea
                              className="mh-html-area"
                              value={b.html}
                              onChange={(e) =>
                                updateBlok(b.id, {
                                  html: e.target.value,
                                } as Partial<MateriBlok>)
                              }
                              onBlur={(e) =>
                                updateBlok(b.id, {
                                  html: bersihHtmlMateri(e.target.value),
                                } as Partial<MateriBlok>)
                              }
                              spellCheck={false}
                              aria-label="Sumber HTML blok teks"
                            />
                            <p className="mh-html-hint">
                              Tag aman: p, h2–h4, daftar, tebal/miring, tabel (th/td + colspan),
                              blockquote, hr, mark, code/pre, dl/dt/dd, dan kunci jawaban lipat{' '}
                              <code>&lt;details&gt;&lt;summary&gt;Lihat kunci jawaban&lt;/summary&gt;…&lt;/details&gt;</code>;
                              rumus <code>$…$</code> / <code>$$…$$</code>. Tanpa style/class/script.
                            </p>
                            <MateriTeksPratinjau
                              html={b.html}
                              kosong="Belum ada isi — ketik HTML di atas."
                            />
                          </>
                        ) : (
                          <>
                            <MateriRichEditor toolbar="ringkas"
                              value={b.html}
                              onChange={(html) =>
                                updateBlok(b.id, { html } as Partial<MateriBlok>)
                              }
                              placeholder="Tulis materi di sini… Rumus: $x^2$ atau $$\\frac{a}{b}$$"
                              minRem={5}
                              gayaBaca
                            />
                            {materiPunyaRumus(b.html) && (
                              <MateriTeksPratinjau
                                html={b.html}
                                label="Pratinjau rumus (seperti di pembaca)"
                              />
                            )}
                          </>
                        )}
                      </div>
                    ) : b.tipe === 'gambar' ? (
                      <div className="mh-img-edit">
                        {b.url ? (
                          <img src={b.url} alt={b.alt || ''} className="mh-img-preview" />
                        ) : (
                          <div className="mh-img-empty">
                            {b.petunjukGambar?.trim()
                              ? 'Petunjuk siap — generate gambar AI, unggah file, atau tempel gambar'
                              : 'Belum ada gambar — unggah file atau tempel gambar'}
                          </div>
                        )}
                        <label className="materi-field">
                          <span>Keterangan (opsional)</span>
                          <input
                            value={b.caption || ''}
                            onChange={(e) => updateBlok(b.id, { caption: e.target.value })}
                            placeholder="Caption gambar"
                          />
                        </label>
                        {bolehAi && (
                          <label className="materi-field">
                            <span>Petunjuk ilustrasi AI (blok ini saja)</span>
                            <textarea
                              rows={2}
                              value={b.petunjukGambar || ''}
                              onChange={(e) =>
                                updateBlok(b.id, {
                                  petunjukGambar: e.target.value,
                                } as Partial<MateriBlok>)
                              }
                              placeholder="Contoh: infografis luas persegi panjang, warna pastel, tanpa angka jawaban"
                              disabled={busyGambarId === b.id}
                            />
                          </label>
                        )}
                        <div className="mh-img-actions">
                          {bolehAi && (
                            <button
                              type="button"
                              className="lms-btn-primary"
                              disabled={
                                busy ||
                                busyAi ||
                                busyGambarId === b.id ||
                                !(b.petunjukGambar || '').trim()
                              }
                              onClick={() => void generateGambarBlok(b.id)}
                            >
                              {busyGambarId === b.id
                                ? 'AI menggambar…'
                                : b.url
                                  ? 'Generate ulang gambar'
                                  : 'Generate gambar AI'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="lms-btn-secondary"
                            disabled={busy || busyGambarId === b.id}
                            title="Pilih file gambar dari perangkat"
                            onClick={() => {
                              setBlokSiapTempel(null)
                              setUnggahUntukBlok(b.id)
                              fileRef.current?.click()
                            }}
                          >
                            {b.url ? 'Ganti file' : 'Unggah file'}
                          </button>
                          <button
                            type="button"
                            className="lms-btn-secondary"
                            disabled={busy || busyGambarId === b.id}
                            title="Tempel gambar yang sudah disalin (screenshot / Salin gambar)"
                            onClick={() => void tempelKeBlok(b.id)}
                          >
                            {b.url ? '⎘ Tempel pengganti' : '⎘ Tempel gambar'}
                          </button>
                        </div>
                        {blokSiapTempel === b.id && (
                          <div
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[12px] text-emerald-900"
                            role="status"
                          >
                            <span>
                              Siap menerima tempel — tekan <strong>Ctrl+V</strong> (⌘V di Mac) sekarang.
                            </span>
                            <button
                              type="button"
                              className="mh-link-btn"
                              onClick={() => setBlokSiapTempel(null)}
                            >
                              Batal
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <MateriMediaEditor
                        blok={b}
                        kelas={kelas}
                        disabled={busy}
                        onChange={(patch) => updateBlok(b.id, patch)}
                        onError={setError}
                      />
                    )}
                  </div>
                ))}
              </div>

              <div className="mh-sisip" aria-label="Tambah konten">
                <span className="mh-sisip-label">Tambah</span>
                <button type="button" className="mh-sisip-btn" onClick={tambahBlokTeks} disabled={busy}>
                  Teks
                </button>
                <button type="button" className="mh-sisip-btn" onClick={mulaiUnggahGambar} disabled={busy}>
                  Gambar
                </button>
                <button type="button" className="mh-sisip-btn" onClick={() => tambahBlokMedia('video')} disabled={busy}>
                  Video
                </button>
                <button type="button" className="mh-sisip-btn" onClick={() => tambahBlokMedia('audio')} disabled={busy}>
                  Audio
                </button>
                <span className="mh-sisip-hint">Tempel gambar: Ctrl+V</span>
              </div>
            </div>
          )}

        </section>
      </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void onFileGambar(e.target.files?.[0] ?? null)}
      />
      <input
        ref={importRef}
        type="file"
        accept=".json,application/json,text/json"
        className="hidden"
        onChange={(e) => void onFileImporHalaman(e.target.files?.[0] ?? null)}
      />
    </div>
  )
}
