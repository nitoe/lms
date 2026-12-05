/**
 * Dialog guru mengunggah bukti pengumpulan atas nama siswa
 * (gadget tidak tersedia / terkendala). ANTIREGRESI §Tugas.GuruUnggahKumpul.
 *
 * Mode bukti berlabel: satu kartu per bukti (foto atau video) sesuai `tugas.buktiList`.
 * Mode lama (tanpa label): beberapa foto bebas seperti pengumpulan siswa klasik.
 * Dokumen/PDF: tidak ada slot khusus di model pengumpulan (hanya foto + video) —
 * unggah sebagai foto (scan/foto halaman) pada bukti berjenis foto.
 *
 * Tempel gambar (Ctrl+V / ⌘V atau tombol «Tempel gambar»): gambar dari papan klip (tangkapan layar,
 * foto yang disalin dari WhatsApp Web, dsb.) masuk ke daftar foto yang SAMA dengan «Pilih foto…»,
 * jadi jalur kompres → kirimPengumpulan tidak berubah. ANTIREGRESI §Tugas.GuruTempelGambar.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { adaBukti, kelompokBuktiPerTahap, rapikanBuktiList } from '../lib/buktiTugas'
import { auth } from '../lib/firebase'
import { ambilGambarDariClipboardApi } from '../lib/gambar'
import {
  kirimPengumpulan,
  muatFotoBerslot,
  siapkanFoto,
  type PengumpulanDok,
} from '../lib/pengumpulan'
import { muatSiswaKelas, type SiswaDasar } from '../lib/siswaAuth'
import {
  kompresVideo,
  periksaVideo,
  videoLangsung,
  type VideoSiap,
} from '../lib/videoTugas'
import { LABEL_TAHAP, type BuktiTugas, type TugasLms } from '../types/tugas'

type Props = {
  tugas: TugasLms
  /** Pengumpulan yang sudah ada (untuk tandai siswa yang sudah kumpul). */
  sudahKumpul: PengumpulanDok[]
  onSelesai: (dok: PengumpulanDok) => void
  onBatal: () => void
}

/** Isi per bukti berlabel. */
type IsiBukti = {
  /** Foto baru (belum dikompres) — diisi untuk bukti jenis foto. */
  fotoFiles: File[]
  /** Video baru — diisi untuk bukti jenis video. */
  videoFile: File | null
}

function isiKosong(): IsiBukti {
  return { fotoFiles: [], videoFile: null }
}

/** Batas foto: per bukti berlabel dan pada mode tanpa label (sama dengan «Pilih foto…»). */
const MAKS_FOTO_PER_BUKTI = 5
const MAKS_FOTO_BEBAS = 10

/** Semua gambar dari event paste (screenshot biasanya 1 berkas, salinan dari aplikasi lain bisa lebih). */
function gambarDariPaste(dt: DataTransfer | null | undefined): File[] {
  const out: File[] = []
  if (!dt) return out
  if (dt.items && dt.items.length > 0) {
    for (let i = 0; i < dt.items.length; i++) {
      const it = dt.items[i]
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile()
        if (f) out.push(f)
      }
    }
  }
  if (out.length === 0 && dt.files && dt.files.length > 0) {
    for (let i = 0; i < dt.files.length; i++) {
      const f = dt.files[i]
      if (f && f.type.startsWith('image/')) out.push(f)
    }
  }
  return out
}

/** Gambar kecil untuk memastikan foto yang dipilih/ditempel sudah benar. */
function PratinjauFoto({ file }: { file: File }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const u = URL.createObjectURL(file)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  if (!url) return <span style={{ width: 44, height: 44, flex: 'none' }} />
  return (
    <img
      src={url}
      alt=""
      style={{
        width: 44,
        height: 44,
        objectFit: 'cover',
        borderRadius: 6,
        border: '1px solid #e2e8f0',
        flex: 'none',
      }}
    />
  )
}

export default function GuruUnggahKumpulDialog({
  tugas,
  sudahKumpul,
  onSelesai,
  onBatal,
}: Props) {
  const { profil } = useAuth()
  const [roster, setRoster] = useState<SiswaDasar[] | null>(null)
  const [galatRoster, setGalatRoster] = useState('')
  const [siswaId, setSiswaId] = useState('')
  const [catatan, setCatatan] = useState('Diunggah guru (siswa terkendala gadget).')
  /** Mode tanpa label: daftar foto bebas. */
  const [filesBebas, setFilesBebas] = useState<File[]>([])
  /** Mode berlabel: isi per buktiId. */
  const [isiPerBukti, setIsiPerBukti] = useState<Record<string, IsiBukti>>({})
  const [busy, setBusy] = useState(false)
  const [galat, setGalat] = useState('')
  const [progres, setProgres] = useState('')
  /** Bukti foto yang menerima tempelan Ctrl+V (diklik guru). Kosong = bukti foto pertama. */
  const [kartuAktif, setKartuAktif] = useState('')
  const [infoTempel, setInfoTempel] = useState('')
  const urutTempelRef = useRef(0)
  const infoTimerRef = useRef<number | null>(null)
  const fileBebasRef = useRef<HTMLInputElement | null>(null)
  /** Ref input file per buktiId (foto multi / video). */
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  const kelasList = useMemo(() => {
    const utama = String(tugas.kelas || '').toUpperCase()
    const lain = (tugas.kelasList || []).map((k) => String(k).toUpperCase())
    return [...new Set([utama, ...lain].filter(Boolean))]
  }, [tugas.kelas, tugas.kelasList])

  const sudahSet = useMemo(
    () => new Set(sudahKumpul.map((d) => d.siswaId)),
    [sudahKumpul],
  )

  const daftarBukti = useMemo(() => rapikanBuktiList(tugas.buktiList), [tugas.buktiList])
  const modeBerlabel = adaBukti(tugas) && daftarBukti.length > 0
  const kelompokTahap = useMemo(
    () => (modeBerlabel ? kelompokBuktiPerTahap(daftarBukti) : []),
    [modeBerlabel, daftarBukti],
  )

  useEffect(() => {
    let batal = false
    ;(async () => {
      setGalatRoster('')
      try {
        const semua: SiswaDasar[] = []
        for (const k of kelasList) {
          const s = await muatSiswaKelas(k)
          semua.push(...s)
        }
        const map = new Map<string, SiswaDasar>()
        for (const s of semua) map.set(s.id, s)
        const list = [...map.values()].sort((a, b) =>
          (a.nama || '').localeCompare(b.nama || '', 'id'),
        )
        if (!batal) setRoster(list)
      } catch (e) {
        if (!batal) {
          setGalatRoster(e instanceof Error ? e.message : 'Gagal memuat roster siswa.')
          setRoster([])
        }
      }
    })()
    return () => {
      batal = true
    }
  }, [kelasList])

  // Inisialisasi slot kosong per bukti saat daftar berubah
  useEffect(() => {
    if (!modeBerlabel) return
    setIsiPerBukti((prev) => {
      const next: Record<string, IsiBukti> = {}
      for (const b of daftarBukti) {
        next[b.id] = prev[b.id] ?? isiKosong()
      }
      return next
    })
  }, [modeBerlabel, daftarBukti])

  const siswaTerpilih = roster?.find((s) => s.id === siswaId) || null
  const sudahAda = siswaId ? sudahSet.has(siswaId) : false
  const adaKumpul = sudahKumpul.find((d) => d.siswaId === siswaId) || null

  const tambahFotoBukti = useCallback((buktiId: string, files: File[]) => {
    const gambar = files.filter((f) => f.type.startsWith('image/'))
    if (!gambar.length) return
    setIsiPerBukti((prev) => {
      const cur = prev[buktiId] ?? isiKosong()
      return {
        ...prev,
        [buktiId]: {
          ...cur,
          fotoFiles: [...cur.fotoFiles, ...gambar].slice(0, MAKS_FOTO_PER_BUKTI),
          videoFile: null,
        },
      }
    })
  }, [])

  const setVideoBukti = useCallback((buktiId: string, files: FileList | null) => {
    const f = files?.[0]
    if (!f) return
    if (!f.type.startsWith('video/')) return
    setIsiPerBukti((prev) => ({
      ...prev,
      [buktiId]: { fotoFiles: [], videoFile: f },
    }))
  }, [])

  const hapusFotoBukti = (buktiId: string, idx: number) => {
    setIsiPerBukti((prev) => {
      const cur = prev[buktiId] ?? isiKosong()
      return {
        ...prev,
        [buktiId]: { ...cur, fotoFiles: cur.fotoFiles.filter((_, i) => i !== idx) },
      }
    })
  }

  const hapusVideoBukti = (buktiId: string) => {
    setIsiPerBukti((prev) => ({
      ...prev,
      [buktiId]: { ...(prev[buktiId] ?? isiKosong()), videoFile: null },
    }))
  }

  // ---- Tempel gambar ----
  const buktiFoto = useMemo(() => daftarBukti.filter((b) => b.jenis !== 'video'), [daftarBukti])
  const aktifId = useMemo(() => {
    if (!modeBerlabel) return ''
    if (kartuAktif && buktiFoto.some((b) => b.id === kartuAktif)) return kartuAktif
    return buktiFoto[0]?.id ?? ''
  }, [modeBerlabel, kartuAktif, buktiFoto])

  const infoSingkat = useCallback((teks: string) => {
    setInfoTempel(teks)
    if (infoTimerRef.current) window.clearTimeout(infoTimerRef.current)
    infoTimerRef.current = window.setTimeout(() => setInfoTempel(''), 4000)
  }, [])

  useEffect(
    () => () => {
      if (infoTimerRef.current) window.clearTimeout(infoTimerRef.current)
    },
    [],
  )

  /** Beri nama unik (clipboard selalu bernama «image.png») supaya daftar foto mudah dibedakan. */
  const namaiTempelan = (f: File): File => {
    urutTempelRef.current += 1
    const t = f.type || 'image/png'
    const ext = t.includes('jpeg') || t.includes('jpg') ? 'jpg' : t.includes('webp') ? 'webp' : 'png'
    return new File([f], `tempelan-${urutTempelRef.current}.${ext}`, {
      type: t,
      lastModified: Date.now(),
    })
  }

  const tambahTempelan = (asli: File[], buktiTujuan?: string) => {
    setGalat('')
    const files = asli.map(namaiTempelan)
    if (files.length === 0) return

    if (!modeBerlabel) {
      const muat = MAKS_FOTO_BEBAS - filesBebas.length
      if (muat <= 0) {
        setGalat(`Maksimal ${MAKS_FOTO_BEBAS} foto. Hapus salah satu dulu.`)
        return
      }
      setFilesBebas((prev) => [...prev, ...files].slice(0, MAKS_FOTO_BEBAS))
      infoSingkat(
        files.length > muat
          ? `${muat} dari ${files.length} gambar ditempel (batas ${MAKS_FOTO_BEBAS} foto).`
          : files.length === 1
            ? 'Gambar ditempel.'
            : `${files.length} gambar ditempel.`,
      )
      return
    }

    const tujuan = buktiFoto.find((b) => b.id === (buktiTujuan || aktifId))
    if (!tujuan) {
      setGalat('Tugas ini tidak punya bukti berjenis foto. Untuk bukti video, pilih berkas videonya.')
      return
    }
    const muat = MAKS_FOTO_PER_BUKTI - (isiRef.current[tujuan.id]?.fotoFiles.length ?? 0)
    if (muat <= 0) {
      setGalat(`«${tujuan.label}» sudah berisi ${MAKS_FOTO_PER_BUKTI} foto (batas). Hapus salah satu dulu.`)
      return
    }
    tambahFotoBukti(tujuan.id, files)
    setKartuAktif(tujuan.id)
    infoSingkat(
      files.length > muat
        ? `${muat} dari ${files.length} gambar ditempel ke «${tujuan.label}» (batas ${MAKS_FOTO_PER_BUKTI} foto).`
        : `${files.length === 1 ? 'Gambar' : `${files.length} gambar`} ditempel ke «${tujuan.label}».`,
    )
  }

  // Ref agar pendengar paste (dipasang sekali) selalu memakai state terbaru.
  const tambahRef = useRef(tambahTempelan)
  tambahRef.current = tambahTempelan
  const isiRef = useRef(isiPerBukti)
  isiRef.current = isiPerBukti
  const busyRef = useRef(busy)
  busyRef.current = busy

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (busyRef.current) return
      const target = e.target as HTMLElement | null
      if (target?.closest?.('input[type="file"]')) return
      const files = gambarDariPaste(e.clipboardData)
      if (files.length === 0) return // teks biasa: biarkan perilaku bawaan (mis. catatan)
      const adaTeks = (e.clipboardData?.getData('text/plain') || '').trim().length > 0
      const tagTarget = target?.tagName
      if (adaTeks && (tagTarget === 'TEXTAREA' || tagTarget === 'INPUT')) return
      e.preventDefault()
      e.stopPropagation()
      tambahRef.current(files)
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [])

  const tempelDariPapan = async (buktiId?: string) => {
    setGalat('')
    try {
      const f = await ambilGambarDariClipboardApi()
      if (!f) {
        setGalat('Papan klip tidak berisi gambar. Salin gambar dulu (tangkapan layar atau «Salin gambar»).')
        return
      }
      tambahRef.current([f], buktiId)
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Gagal membaca papan klip.')
    }
  }

  const adaIsiBaru = useMemo(() => {
    if (!modeBerlabel) return filesBebas.length > 0
    return daftarBukti.some((b) => {
      const isi = isiPerBukti[b.id]
      if (!isi) return false
      return isi.fotoFiles.length > 0 || !!isi.videoFile
    })
  }, [modeBerlabel, filesBebas, daftarBukti, isiPerBukti])

  const siapkanVideo = async (file: File, label: string): Promise<VideoSiap> => {
    setProgres(`Memeriksa video «${label}»…`)
    const meta = await periksaVideo(file)
    const langsung = videoLangsung(file, meta.durasi)
    if (langsung) return langsung
    setProgres(`Mengompres video «${label}»…`)
    return kompresVideo(file, (p) => {
      setProgres(`Mengompres video «${label}»… ${Math.round(p * 100)}%`)
    })
  }

  const kirim = async () => {
    setGalat('')
    if (!siswaTerpilih) {
      setGalat('Pilih siswa terlebih dahulu.')
      return
    }
    if (!adaIsiBaru && !adaKumpul) {
      setGalat(
        modeBerlabel
          ? 'Isi minimal satu bukti (foto atau video sesuai jenisnya).'
          : 'Pilih minimal satu foto bukti.',
      )
      return
    }
    const uid = auth.currentUser?.uid
    if (!uid) {
      setGalat('Sesi guru tidak valid. Muat ulang halaman.')
      return
    }
    setBusy(true)
    setProgres('Menyiapkan…')
    try {
      const kelasSiswa = String(siswaTerpilih.kelas || tugas.kelas).toUpperCase()
      const olehGuru = { uid, nama: profil?.nama || '' }

      if (!modeBerlabel) {
        // Mode lama: foto bebas 1..10
        if (filesBebas.length === 0 && !adaKumpul) {
          throw new Error('Pilih minimal satu foto bukti.')
        }
        const dataUrls: string[] = []
        for (let i = 0; i < filesBebas.length; i++) {
          setProgres(`Mengompres foto ${i + 1}/${filesBebas.length}…`)
          dataUrls.push(await siapkanFoto(filesBebas[i]))
        }
        setProgres('Mengunggah…')
        const dok = await kirimPengumpulan({
          tugas,
          siswaId: siswaTerpilih.id,
          siswaNama: siswaTerpilih.nama || siswaTerpilih.id,
          kelas: kelasSiswa,
          foto: dataUrls.length ? dataUrls : undefined,
          catatan: catatan.trim().slice(0, 500),
          ada: adaKumpul,
          olehGuru,
        })
        onSelesai(dok)
        return
      }

      // Mode berlabel: gabung data lama + unggahan baru per slot bukti
      const fotoSlot: Record<number, string> = {}
      const buktiSlots: Record<string, number[]> = {}
      const videoBaru: Record<number, VideoSiap> = {}
      const videoPertahankan: number[] = []

      // Muat foto lama bila ada (agar bukti yang tidak diubah tetap ada)
      if (adaKumpul?.fotoIds?.length) {
        setProgres('Memuat bukti lama…')
        const lama = await muatFotoBerslot(adaKumpul.fotoIds)
        for (const [k, v] of Object.entries(lama)) {
          const n = Number(k)
          if (n >= 1 && n <= 10 && v) fotoSlot[n] = v
        }
        if (adaKumpul.buktiSlots) {
          for (const [bid, slots] of Object.entries(adaKumpul.buktiSlots)) {
            buktiSlots[bid] = [...slots]
          }
        } else {
          // Fallback: slot primer per bukti bila ada foto
          for (const b of daftarBukti) {
            if (b.jenis !== 'video' && fotoSlot[b.slot]) buktiSlots[b.id] = [b.slot]
          }
        }
      }
      // Video lama dipertahankan kecuali diganti
      for (const n of Object.keys(adaKumpul?.videos ?? {}).map(Number)) {
        videoPertahankan.push(n)
      }

      // Slot ekstra yang sudah dipakai (untuk multi-foto)
      const slotDipakai = new Set<number>([
        ...Object.keys(fotoSlot).map(Number),
        ...Object.keys(adaKumpul?.videos ?? {}).map(Number),
        ...daftarBukti.map((b) => b.slot),
      ])

      const slotBebas = (): number => {
        for (let s = 1; s <= 10; s++) if (!slotDipakai.has(s)) return s
        return 0
      }

      for (const b of daftarBukti) {
        const isi = isiPerBukti[b.id] ?? isiKosong()
        const isVideo = b.jenis === 'video'

        if (isVideo) {
          if (isi.videoFile) {
            const siap = await siapkanVideo(isi.videoFile, b.label)
            videoBaru[b.slot] = siap
            // Lepas dari pertahankan (diganti)
            const idx = videoPertahankan.indexOf(b.slot)
            if (idx >= 0) videoPertahankan.splice(idx, 1)
            // Hapus foto di slot yang sama bila ada
            delete fotoSlot[b.slot]
            delete buktiSlots[b.id]
            slotDipakai.add(b.slot)
          }
          continue
        }

        // Bukti foto
        if (isi.fotoFiles.length > 0) {
          const slotsBaru: number[] = []
          for (let i = 0; i < isi.fotoFiles.length; i++) {
            setProgres(`Mengompres «${b.label}» foto ${i + 1}/${isi.fotoFiles.length}…`)
            const dataUrl = await siapkanFoto(isi.fotoFiles[i])
            let slot = i === 0 ? b.slot : slotBebas()
            if (slot === 0) {
              throw new Error(
                `Slot foto penuh (maks. 10). Kurangi foto pada «${b.label}» atau bukti lain.`,
              )
            }
            // Slot primer selalu b.slot untuk foto pertama
            if (i === 0) slot = b.slot
            fotoSlot[slot] = dataUrl
            slotsBaru.push(slot)
            slotDipakai.add(slot)
          }
          buktiSlots[b.id] = slotsBaru
          // Jika sebelumnya video di slot ini, jangan pertahankan
          const idx = videoPertahankan.indexOf(b.slot)
          if (idx >= 0) videoPertahankan.splice(idx, 1)
        }
      }

      // Validasi wajib: foto di slot / multi, atau video
      const kurang: string[] = []
      for (const b of daftarBukti) {
        if (b.wajib === false) continue
        if (b.jenis === 'video') {
          const adaV =
            !!videoBaru[b.slot] ||
            (videoPertahankan.includes(b.slot) && !!adaKumpul?.videos?.[b.slot])
          if (!adaV) kurang.push(b.label)
        } else {
          const slots = buktiSlots[b.id]?.length ? buktiSlots[b.id]! : [b.slot]
          const adaF = slots.some((s) => !!fotoSlot[s])
          if (!adaF) kurang.push(b.label)
        }
      }
      if (kurang.length) {
        throw new Error(`Bukti wajib belum lengkap: ${kurang.join(', ')}.`)
      }

      const adaFoto = Object.keys(fotoSlot).length > 0
      const adaVideo =
        Object.keys(videoBaru).length > 0 ||
        videoPertahankan.some((n) => !!adaKumpul?.videos?.[n])
      if (!adaFoto && !adaVideo) {
        throw new Error('Belum ada bukti yang diisi.')
      }

      setProgres('Mengunggah…')
      const dok = await kirimPengumpulan({
        tugas,
        siswaId: siswaTerpilih.id,
        siswaNama: siswaTerpilih.nama || siswaTerpilih.id,
        kelas: kelasSiswa,
        fotoSlot: adaFoto ? fotoSlot : undefined,
        buktiSlots: Object.keys(buktiSlots).length ? buktiSlots : undefined,
        videoBaru: Object.keys(videoBaru).length ? videoBaru : undefined,
        videoPertahankan,
        catatan: catatan.trim().slice(0, 500),
        ada: adaKumpul,
        olehGuru,
      })
      onSelesai(dok)
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Gagal mengunggah pengumpulan.')
    } finally {
      setBusy(false)
      setProgres('')
    }
  }

  const renderKartuBukti = (b: BuktiTugas) => {
    const isi = isiPerBukti[b.id] ?? isiKosong()
    const isVideo = b.jenis === 'video'
    const inputId = `guru-bukti-${b.id}`

    return (
      <div
        key={b.id}
        className="td-bukti-kartu"
        onClick={() => {
          if (!isVideo) setKartuAktif(b.id)
        }}
        style={{
          border: !isVideo && b.id === aktifId && buktiFoto.length > 1
            ? '2px solid #6366f1'
            : '1px solid var(--color-border, #e2e8f0)',
          borderRadius: '0.75rem',
          padding: !isVideo && b.id === aktifId && buktiFoto.length > 1
            ? 'calc(0.75rem - 1px) calc(0.85rem - 1px)'
            : '0.75rem 0.85rem',
          marginBottom: '0.55rem',
          background: '#fafbfc',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem 0.6rem', alignItems: 'baseline' }}>
          <strong style={{ fontSize: '0.9rem' }}>{b.label}</strong>
          <span
            style={{
              fontSize: '0.65rem',
              fontWeight: 800,
              borderRadius: 999,
              padding: '0.1rem 0.45rem',
              background: isVideo ? '#fef3c7' : '#e0e7ff',
              color: isVideo ? '#92400e' : '#3730a3',
            }}
          >
            {isVideo ? 'Video' : 'Foto'}
          </span>
          {b.wajib !== false ? (
            <span style={{ fontSize: '0.65rem', fontWeight: 700, color: '#be123c' }}>Wajib</span>
          ) : (
            <span style={{ fontSize: '0.65rem', color: '#64748b' }}>Opsional</span>
          )}
        </div>
        {b.petunjuk && (
          <p style={{ margin: '0.35rem 0 0.5rem', fontSize: '0.78rem', color: '#475569', lineHeight: 1.45 }}>
            {b.petunjuk}
          </p>
        )}
        {!isVideo && (
          <p style={{ margin: '0 0 0.45rem', fontSize: '0.72rem', color: '#64748b' }}>
            Dokumen/PDF: foto atau scan halaman (unggah sebagai gambar).
            {buktiFoto.length > 1 && b.id === aktifId
              ? ' Kartu ini sedang menerima tempelan Ctrl+V.'
              : ''}
          </p>
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center' }}>
          <button
            type="button"
            className="tg-btn"
            disabled={busy}
            onClick={() => inputRefs.current[b.id]?.click()}
          >
            {isVideo
              ? isi.videoFile
                ? 'Ganti video…'
                : 'Pilih video…'
              : isi.fotoFiles.length
                ? 'Tambah foto…'
                : 'Pilih foto…'}
          </button>
          {!isVideo && (
            <button
              type="button"
              className="tg-btn"
              disabled={busy}
              onClick={() => {
                setKartuAktif(b.id)
                void tempelDariPapan(b.id)
              }}
            >
              Tempel gambar
            </button>
          )}
          <input
            ref={(el) => {
              inputRefs.current[b.id] = el
            }}
            id={inputId}
            type="file"
            accept={isVideo ? 'video/*' : 'image/*'}
            multiple={!isVideo}
            hidden
            disabled={busy}
            onChange={(e) => {
              if (isVideo) setVideoBukti(b.id, e.target.files)
              else tambahFotoBukti(b.id, [...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </div>

        {!isVideo && isi.fotoFiles.length > 0 && (
          <ul style={{ margin: '0.45rem 0 0', paddingLeft: 0, listStyle: 'none', fontSize: '0.8rem' }}>
            {isi.fotoFiles.map((f, i) => (
              <li
                key={`${f.name}-${i}`}
                style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.25rem 0' }}
              >
                <PratinjauFoto file={f} />
                <span>
                  {i + 1}. {f.name}{' '}
                  <button
                    type="button"
                    className="tg-btn"
                    style={{ fontSize: '0.7rem', padding: '0.05rem 0.35rem' }}
                    disabled={busy}
                    onClick={() => hapusFotoBukti(b.id, i)}
                  >
                    ×
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        {isVideo && isi.videoFile && (
          <p style={{ margin: '0.45rem 0 0', fontSize: '0.8rem' }}>
            {isi.videoFile.name}{' '}
            <button
              type="button"
              className="tg-btn"
              style={{ fontSize: '0.7rem', padding: '0.05rem 0.35rem' }}
              disabled={busy}
              onClick={() => hapusVideoBukti(b.id)}
            >
              ×
            </button>
          </p>
        )}
      </div>
    )
  }

  return (
    <div className="tg-dialog-latar" role="presentation" onClick={() => !busy && onBatal()}>
      <div
        className="tg-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guru-unggah-judul"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(36rem, 100%)', maxHeight: 'min(92vh, 40rem)' }}
      >
        <h3 id="guru-unggah-judul" className="tg-dialog-judul">
          Unggah bukti untuk siswa
        </h3>
        <p className="tg-dialog-teks">
          Bukti disimpan sebagai pengumpulan siswa (ditandai «Diunggah guru»). Isi sesuai jenis tiap
          bukti. Gambar juga bisa <strong>ditempel</strong> (Ctrl+V / ⌘V) dari tangkapan layar atau
          foto yang disalin{modeBerlabel && buktiFoto.length > 1 ? '; klik kartu bukti tujuan dulu' : ''}.
          Bila nilai sudah diisi, reset pengumpulan dulu.
        </p>

        {galatRoster && <p className="tg-pesan tg-pesan--error">{galatRoster}</p>}

        <label className="td-field" style={{ display: 'block', marginBottom: '0.75rem' }}>
          <span className="td-label">Siswa</span>
          <select
            className="td-input"
            value={siswaId}
            disabled={busy || !roster}
            onChange={(e) => setSiswaId(e.target.value)}
          >
            <option value="">{roster ? '— Pilih siswa —' : 'Memuat roster…'}</option>
            {(roster || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.nama}
                {s.kelas ? ` (${s.kelas})` : ''}
                {sudahSet.has(s.id) ? ' · sudah kumpul' : ''}
              </option>
            ))}
          </select>
        </label>

        {sudahAda && (
          <p className="tg-pesan tg-pesan--info">
            Siswa ini sudah punya pengumpulan. Bukti yang Anda isi di sini <strong>mengganti</strong>{' '}
            slot tersebut; slot yang tidak diubah tetap dipertahankan.
          </p>
        )}

        {tugas.modeKelompok && (
          <p className="tg-pesan tg-pesan--info">
            Tugas kelompok: unggah atas nama <strong>ketua</strong> agar status «terkumpul» terbaca
            untuk seluruh anggota.
          </p>
        )}

        {modeBerlabel ? (
          <div style={{ marginBottom: '0.75rem' }}>
            <span className="td-label" style={{ display: 'block', marginBottom: '0.4rem' }}>
              Bukti tugas ({daftarBukti.length})
            </span>
            {kelompokTahap.length > 0
              ? kelompokTahap.map((grp, gi) => (
                  <div key={grp.tahap || `tanpa-${gi}`} style={{ marginBottom: '0.65rem' }}>
                    {grp.tahap && (
                      <p
                        style={{
                          margin: '0 0 0.35rem',
                          fontSize: '0.72rem',
                          fontWeight: 750,
                          letterSpacing: '0.04em',
                          textTransform: 'uppercase',
                          color: '#64748b',
                        }}
                      >
                        {LABEL_TAHAP[grp.tahap] || grp.tahap}
                      </p>
                    )}
                    {grp.items.map(({ b }) => renderKartuBukti(b))}
                  </div>
                ))
              : daftarBukti.map((b) => renderKartuBukti(b))}
          </div>
        ) : (
          <div style={{ marginBottom: '0.75rem' }}>
            <span className="td-label">Foto bukti</span>
            <p style={{ margin: '0.25rem 0 0.45rem', fontSize: '0.78rem', color: '#64748b' }}>
              Tugas ini tanpa bukti berlabel. Unggah foto (dokumen: scan/foto halaman).
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.25rem' }}>
              <button
                type="button"
                className="tg-btn"
                disabled={busy}
                onClick={() => fileBebasRef.current?.click()}
              >
                Pilih foto…
              </button>
              <button
                type="button"
                className="tg-btn"
                disabled={busy}
                onClick={() => void tempelDariPapan()}
              >
                Tempel gambar
              </button>
              {filesBebas.length > 0 && (
                <button
                  type="button"
                  className="tg-btn"
                  disabled={busy}
                  onClick={() => setFilesBebas([])}
                >
                  Hapus semua ({filesBebas.length})
                </button>
              )}
            </div>
            <input
              ref={fileBebasRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => {
                const list = e.target.files
                if (!list?.length) return
                const gambar = [...list].filter((f) => f.type.startsWith('image/'))
                setFilesBebas((prev) => [...prev, ...gambar].slice(0, 10))
                e.target.value = ''
              }}
            />
            {filesBebas.length > 0 && (
              <ul style={{ margin: '0.5rem 0 0', paddingLeft: 0, listStyle: 'none', fontSize: '0.82rem' }}>
                {filesBebas.map((f, i) => (
                  <li
                    key={`${f.name}-${i}`}
                    style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', margin: '0.25rem 0' }}
                  >
                    <PratinjauFoto file={f} />
                    <span>
                      {i + 1}. {f.name}{' '}
                      <button
                        type="button"
                        className="tg-btn"
                        style={{ fontSize: '0.7rem', padding: '0.05rem 0.35rem' }}
                        disabled={busy}
                        onClick={() => setFilesBebas((prev) => prev.filter((_, j) => j !== i))}
                      >
                        ×
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <label className="td-field" style={{ display: 'block', marginBottom: '0.75rem' }}>
          <span className="td-label">Catatan (opsional)</span>
          <textarea
            className="td-input"
            rows={2}
            maxLength={500}
            value={catatan}
            disabled={busy}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Mis. Foto dari buku siswa, dikumpulkan di kelas"
          />
        </label>

        {galat && <p className="tg-pesan tg-pesan--error">{galat}</p>}
        {infoTempel && (
          <p className="tg-pesan tg-pesan--info" role="status">
            {infoTempel}
          </p>
        )}
        {progres && <p className="td-hint">{progres}</p>}

        <div
          className="tg-dialog-aksi"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '1rem' }}
        >
          <button
            type="button"
            className="tg-btn tg-btn--utama"
            disabled={busy || !siswaId || (!adaIsiBaru && !adaKumpul)}
            onClick={() => void kirim()}
          >
            {busy ? 'Mengunggah…' : sudahAda ? 'Simpan bukti' : 'Unggah bukti'}
          </button>
          <button type="button" className="tg-btn" disabled={busy} onClick={onBatal}>
            Batal
          </button>
        </div>
      </div>
    </div>
  )
}
