import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import SoalGandaDialog from './soal/SoalGandaDialog'
import { useAuth } from '../context/AuthContext'
import { buatPaket, daftarPaket, daftarPaketLomba, hapusPaket, salinPaketKeKelas, simpanPaket } from '../lib/soal'
import { kisiKisiDariPaket, unduhKisiKisiWord, unduhKisiKisiXlsx } from '../lib/kisiKisi'
import { KELAS_LOMBA_BANK } from '../lib/lombaAkses'
import { getTpMapelKelas } from '../lib/tpData'
import { adalahMapelTka, materiTkaUntuk, MAPEL_TKA, TIPE_SOAL_TKA, KELAS_TKA_BANK, LABEL_MAPEL_TKA } from '../lib/tkaAkses'
import {
  buatExportJson,
  gabungkanPaket,
  judulUsulan,
  namaBerkasAman,
  unduhBerkasTeks,
  type ModeGanda,
} from '../lib/gabungPaket'
import type { TpRingkas } from '../types/materi'
import type { KompleksitasSoal, PaketSoal, Soal, TipeSoal } from '../types/soal'
import {
  NAMA_KOMPLEKSITAS,
  NAMA_TIPE,
  URUTAN_KOMPLEKSITAS,
  URUTAN_TIPE,
  normalisasiKompleksitas,
} from '../types/soal'
import {
  buatTemplateCsv,
  buatTemplateCsvTanpaTp,
  buatTemplateCsvTka,
  buatTemplateJson,
  buatTemplateJsonTanpaTp,
  buatTemplateJsonTka,
  parseCsvImport,
  parseJsonImport,
  urutkanTpPrimary,
  validasiMetadata,
  validasiMetadataMultiTp,
  validasiMetadataTanpaTp,
  validasiMetadataTka,
  VALUE_TANPA_TP,
} from '../lib/importSoal'
import { kelasAksenMapel, LABEL_TIPE_PENDEK, materiPaket, paketMemuatMateri } from '../lib/aksenTka'
import { unggahGambar } from '../lib/gambar'
import { kelasBolehSalinMapel } from '../lib/kelasLms'
import '../styles/soal.css'
import '../styles/tka-bank.css'

type Props = { kelas: string; mapel: string; ruangId: string; lombaId?: string; tpKelas?: string }

type GrupMode = 'tidak' | 'tp' | 'tipe' | 'kompleksitas'

function formatTanggal(v: unknown): string {
  const t = v as { toDate?: () => Date } | undefined
  if (!t || typeof t.toDate !== 'function') return 'baru saja'
  return t.toDate().toLocaleString('id-ID', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function hitungTipe(p: PaketSoal): Partial<Record<TipeSoal, number>> {
  if (p.jumlahPerTipe && Object.keys(p.jumlahPerTipe).length) return p.jumlahPerTipe
  const out: Partial<Record<TipeSoal, number>> = {}
  for (const s of p.soal ?? []) {
    out[s.tipe] = (out[s.tipe] ?? 0) + 1
  }
  return out
}

function hitungKompleksitas(p: PaketSoal): Partial<Record<KompleksitasSoal, number>> {
  if (p.jumlahPerKompleksitas && Object.keys(p.jumlahPerKompleksitas).length) {
    return p.jumlahPerKompleksitas
  }
  const out: Partial<Record<KompleksitasSoal, number>> = {}
  for (const s of p.soal ?? []) {
    const k = normalisasiKompleksitas(s.kompleksitas)
    out[k] = (out[k] ?? 0) + 1
  }
  return out
}

export default function BankSoalPanel({ kelas, mapel, ruangId, lombaId, tpKelas }: Props) {
  const { profil } = useAuth()
  const navigate = useNavigate()
  const isTka = adalahMapelTka(mapel)
  const materiTka = materiTkaUntuk(mapel)
  /** Kelas paralel se-tingkat yang guru ampu untuk mapel ini (bukan TKA/Lomba). */
  const kelasTujuanTersedia = useMemo(() => {
    if (lombaId || adalahMapelTka(mapel)) return [] as string[]
    return kelasBolehSalinMapel(profil, kelas, mapel)
  }, [profil, kelas, mapel, lombaId])

  const tipePilihan: readonly TipeSoal[] = isTka ? TIPE_SOAL_TKA : URUTAN_TIPE
  const [list, setList] = useState<PaketSoal[] | null>(null)
  const [tpList, setTpList] = useState<TpRingkas[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [formBuka, setFormBuka] = useState(false)
  const [judul, setJudul] = useState('')
  const [tpId, setTpId] = useState('')
  const [materiId, setMateriId] = useState('')
  const [q, setQ] = useState('')

  /* Import */
  const [formImport, setFormImport] = useState(false)
  /* Salin paket ke kelas paralel se-tingkat (guru mapel) */
  const [paketSalinKelas, setPaketSalinKelas] = useState<PaketSoal | null>(null)
  const [kelasTujuanSalin, setKelasTujuanSalin] = useState<string[]>([])
  const [busySalin, setBusySalin] = useState(false)
  const [infoSalin, setInfoSalin] = useState('')
  const [paketTargetImport, setPaketTargetImport] = useState<PaketSoal | null>(null)
  const [fileImportKePaket, setFileImportKePaket] = useState<File | null>(null)
  const [judulImport, setJudulImport] = useState('')
  const [tpIdImport, setTpIdImport] = useState('')
  const [tpIdsImport, setTpIdsImport] = useState<string[]>([])
  const [materiIdImport, setMateriIdImport] = useState('')
  const [fileImport, setFileImport] = useState<File | null>(null)
  const [infoImport, setInfoImport] = useState('')

  /* Export template */
  const [formExport, setFormExport] = useState(false)
  const [tpIdExport, setTpIdExport] = useState('')
  const [tpIdsExport, setTpIdsExport] = useState<string[]>([])
  const [materiIdExport, setMateriIdExport] = useState('')

  /* Periksa soal ganda: satu paket (tombol di kartu) atau semua paket ruang ini (tombol di toolbar) */
  const [targetGanda, setTargetGanda] = useState<PaketSoal[] | null>(null)

  /* Gabungkan paket */
  const [formGabung, setFormGabung] = useState(false)
  const [terpilih, setTerpilih] = useState<string[]>([])
  const [judulGabung, setJudulGabung] = useState('')
  const [judulGabungManual, setJudulGabungManual] = useState(false)
  const [modeGanda, setModeGanda] = useState<ModeGanda>('lewati')
  const [miripGabung, setMiripGabung] = useState(false)
  const [cariGabung, setCariGabung] = useState('')
  const [sertakanMapelLain, setSertakanMapelLain] = useState(false)
  const [paketMapelLain, setPaketMapelLain] = useState<PaketSoal[]>([])
  const [muatMapelLain, setMuatMapelLain] = useState(false)

  /* Filter & pengelompokan */
  const [filterTp, setFilterTp] = useState('')
  const [filterMateri, setFilterMateri] = useState('')
  const [filterTipe, setFilterTipe] = useState<'' | TipeSoal>('')
  const [filterKompleksitas, setFilterKompleksitas] = useState<'' | KompleksitasSoal>('')
  const [filterStatus, setFilterStatus] = useState<'' | 'draf' | 'siap'>('')
  const [grupMode, setGrupMode] = useState<GrupMode>('tidak')

  /** Paket Lomba: bawa lombaId ke editor agar tombol kembali menuju dashboard Lomba (ANTIREGRESI §Lomba.12). */
  const qLomba = lombaId ? `?lomba=${encodeURIComponent(lombaId)}` : ''

  const muat = useCallback(async () => {
    setError('')
    try {
      if (isTka) {
        // Bank bersama TKA: daftarPaket sudah menggabungkan kelas «6» + sisa migrasi 6A/6B (ANTIREGRESI §121).
        const merged = lombaId ? await daftarPaketLomba(lombaId, mapel) : await daftarPaket(kelas, mapel)
        setList(merged)
        setTpList([])
      } else {
        const [p, tp] = await Promise.all([
          lombaId ? daftarPaketLomba(lombaId, mapel) : daftarPaket(kelas, mapel),
          getTpMapelKelas(mapel, tpKelas || kelas).catch(() => []),
        ])
        setList(p)
        setTpList(tp)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat bank soal.')
      setList([])
    }
  }, [kelas, mapel, isTka, lombaId, tpKelas])

  useEffect(() => {
    void muat()
  }, [muat])

  const tersaring = useMemo(() => {
    if (!list) return []
    const s = q.trim().toLowerCase()
    return list.filter((p) => {
      if (s) {
        const materiHay = (p.soal ?? []).map((x) => x.tipeMateri ?? '').join(' ')
        const hay = `${p.judul} ${p.tpNama ?? ''} ${materiHay}`.toLowerCase()
        if (!hay.includes(s)) return false
      }
      if (filterStatus && p.status !== filterStatus) return false
      if (isTka) {
        if (filterMateri) {
          if (!paketMemuatMateri(p, filterMateri)) return false
        }
      } else if (filterTp) {
        if (filterTp === '__tanpa__') {
          if (p.tpId) return false
        } else if (p.tpId !== filterTp && !(Array.isArray(p.tpIds) && p.tpIds.includes(filterTp))) return false
      }
      if (filterTipe) {
        const jt = hitungTipe(p)
        if (!(jt[filterTipe] ?? 0)) return false
      }
      if (filterKompleksitas) {
        const jk = hitungKompleksitas(p)
        if (!(jk[filterKompleksitas] ?? 0)) return false
      }
      return true
    })
  }, [list, q, filterStatus, filterTp, filterMateri, filterTipe, filterKompleksitas, isTka])

  type Grup = { kunci: string; label: string; item: PaketSoal[] }

  const grupList: Grup[] = useMemo(() => {
    if (isTka) {
      // TKA: grid datar satu blok (mengisi seluruh lebar), diurutkan menurut materi.
      // Label materi sudah tampil di tiap kartu; filter materi lewat chip di atas.
      const urut = (p: PaketSoal) => {
        const m = materiPaket(p)
        if (!m) return 999
        const idx = materiTka.indexOf(m)
        return idx === -1 ? 998 : idx
      }
      const terurut = [...tersaring].sort((a, b) => urut(a) - urut(b))
      return [{ kunci: 'semua', label: '', item: terurut }]
    }
    if (grupMode === 'tidak') {
      return [{ kunci: 'semua', label: '', item: tersaring }]
    }
    const map = new Map<string, Grup>()
    const pastikan = (kunci: string, label: string) => {
      let g = map.get(kunci)
      if (!g) {
        g = { kunci, label, item: [] }
        map.set(kunci, g)
      }
      return g
    }

    for (const p of tersaring) {
      if (grupMode === 'tp') {
        const kunci = p.tpId || '__tanpa__'
        const label = p.tpId
          ? `TP ${p.tpNomor ? `${p.tpNomor}. ` : ''}${p.tpNama || p.tpId}${
              Array.isArray(p.tpIds) && p.tpIds.length > 1 ? ` (+${p.tpIds.length - 1} TP)` : ''
            }`
          : 'Tanpa Tujuan Pembelajaran'
        pastikan(kunci, label).item.push(p)
      } else if (grupMode === 'tipe') {
        const jt = hitungTipe(p)
        const tipeAda = URUTAN_TIPE.filter((t) => (jt[t] ?? 0) > 0)
        if (tipeAda.length === 0) {
          pastikan('__kosong__', 'Belum ada soal').item.push(p)
        } else {
          for (const t of tipeAda) {
            pastikan(t, NAMA_TIPE[t]).item.push(p)
          }
        }
      } else if (grupMode === 'kompleksitas') {
        const jk = hitungKompleksitas(p)
        const ada = URUTAN_KOMPLEKSITAS.filter((k) => (jk[k] ?? 0) > 0)
        if (ada.length === 0) {
          pastikan('L1', NAMA_KOMPLEKSITAS.L1).item.push(p)
        } else {
          for (const k of ada) {
            pastikan(k, NAMA_KOMPLEKSITAS[k]).item.push(p)
          }
        }
      }
    }

    const urutan =
      grupMode === 'tipe'
        ? [...URUTAN_TIPE, '__kosong__']
        : grupMode === 'kompleksitas'
          ? [...URUTAN_KOMPLEKSITAS]
          : null

    const listG = [...map.values()]
    if (urutan) {
      listG.sort((a, b) => {
        const ia = urutan.indexOf(a.kunci as never)
        const ib = urutan.indexOf(b.kunci as never)
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
      })
    } else {
      listG.sort((a, b) => a.label.localeCompare(b.label, 'id'))
    }
    return listG
  }, [tersaring, grupMode, isTka, materiTka])

  const ringkasan = useMemo(() => {
    const semua = list ?? []
    const siap = semua.filter((p) => p.status === 'siap')
    return {
      paket: semua.length,
      siap: siap.length,
      soalSiap: siap.reduce((n, p) => n + (p.jumlahSoal || 0), 0),
    }
  }, [list])

  const hitungPerMateri = useMemo(() => {
    const out = new Map<string, number>()
    if (!isTka) return out
    for (const m of materiTka) {
      out.set(m, (list ?? []).filter((p) => paketMemuatMateri(p, m)).length)
    }
    return out
  }, [list, isTka, materiTka])

  async function buat(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (isTka && !materiId.trim()) {
        setError('Pilih materi TKA untuk paket ini.')
        setBusy(false)
        return
      }
      const tp = !isTka ? tpList.find((t) => t.id === tpId) : undefined
      const id = await buatPaket({
        kelas: lombaId ? KELAS_LOMBA_BANK : isTka ? KELAS_TKA_BANK : kelas,
        mapel,
        ...(lombaId ? { lombaId } : {}),
        judul,
        tpId: tp?.id,
        tpNomor: tp?.nomorTp,
        tpNama: tp?.namaTp,
        tipeMateri: isTka ? materiId.trim() : undefined,
        namaGuru: profil?.nama,
      })
      navigate(`/kelas/${encodeURIComponent(ruangId)}/soal/${id}${qLomba}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat paket soal.')
      setBusy(false)
    }
  }

  async function hapus(p: PaketSoal) {
    if (!confirm(`Hapus paket «${p.judul}» beserta ${p.jumlahSoal} soalnya? Tindakan ini tidak bisa dibatalkan.`)) return
    setBusy(true)
    setError('')
    try {
      await hapusPaket(p.id)
      await muat()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus paket.')
    } finally {
      setBusy(false)
    }
  }

  function bukaSalinKelas(p: PaketSoal) {
    setError('')
    setInfoSalin('')
    setPaketSalinKelas(p)
    setKelasTujuanSalin([])
  }

  function toggleKelasTujuan(k: string) {
    setKelasTujuanSalin((prev) =>
      prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k],
    )
  }

  async function prosesSalinKelas() {
    if (!paketSalinKelas || kelasTujuanSalin.length === 0) return
    setBusySalin(true)
    setError('')
    setInfoSalin('')
    const ok: string[] = []
    const gagal: string[] = []
    try {
      for (const k of kelasTujuanSalin) {
        try {
          await salinPaketKeKelas({
            paketId: paketSalinKelas.id,
            kelasTujuan: k,
            namaGuru: profil?.nama,
          })
          ok.push(k)
        } catch (e: unknown) {
          gagal.push(`${k}: ${e instanceof Error ? e.message : 'gagal'}`)
        }
      }
      if (ok.length) {
        setInfoSalin(
          `Tersalin ke ${ok.join(', ')} sebagai draf. Buka ruang kelas tujuan untuk meninjau/mengedit.`,
        )
        // Muat ulang daftar jika salah satu tujuan = kelas ini (seharusnya tidak)
        await muat()
      }
      if (gagal.length) {
        setError(`Sebagian gagal — ${gagal.join('; ')}`)
      }
      if (ok.length && !gagal.length) {
        setPaketSalinKelas(null)
        setKelasTujuanSalin([])
      }
    } finally {
      setBusySalin(false)
    }
  }

  function unduhTemplate(format: 'json' | 'csv') {
    if (isTka) {
      if (!materiIdExport.trim()) {
        setError('Pilih materi TKA terlebih dahulu.')
        return
      }
      const materi = materiIdExport.trim()
      const slug = materi.replace(/\s+/g, '-').slice(0, 40)
      const nama = `template-tka-${mapel.replace(/\s+/g, '-')}-${slug}.${format}`
      const isi = format === 'json' ? buatTemplateJsonTka(mapel, materi) : buatTemplateCsvTka(mapel, materi)
      const blob = new Blob([isi], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nama
      a.click()
      URL.revokeObjectURL(url)
      setFormExport(false)
      setMateriIdExport('')
      return
    }
    if (tpIdExport === VALUE_TANPA_TP) {
      const nama = `template-soal-${mapel.replace(/\s+/g, '-')}-tanpa-TP.${format}`
      const isi = format === 'json' ? buatTemplateJsonTanpaTp(mapel) : buatTemplateCsvTanpaTp(mapel)
      const blob = new Blob([isi], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = nama
      a.click()
      URL.revokeObjectURL(url)
      setFormExport(false)
      setTpIdExport('')
      return
    }
        // Multi-TP: tpIdsExport; fallback tpIdExport tunggal (regresi dicegah).
    const ids =
      tpIdsExport.length > 0 ? tpIdsExport : tpIdExport && tpIdExport !== VALUE_TANPA_TP ? [tpIdExport] : []
    const tps = urutkanTpPrimary(ids.map((id) => tpList.find((t) => t.id === id)).filter(Boolean) as typeof tpList)
    if (!tps.length) {
      setError('Pilih satu atau beberapa Tujuan Pembelajaran untuk template, atau «Tanpa TP».')
      return
    }
    const slug =
      tps.length > 1 ? `TP${tps.map((t) => t.nomorTp).join('-')}` : `TP${tps[0].nomorTp}`
    const nama = `template-soal-${mapel.replace(/\s+/g, '-')}-${slug}.${format}`
    const isi = format === 'json' ? buatTemplateJson(mapel, tps) : buatTemplateCsv(mapel, tps)
    const blob = new Blob([isi], { type: format === 'json' ? 'application/json' : 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nama
    a.click()
    URL.revokeObjectURL(url)
    setFormExport(false)
    setTpIdExport('')
  }

  /**
   * Unggah gambar base64 dari ekspor tka2026 (`_stimulusImage`) ke lms_gambar,
   * set gambarId, hapus field sementara. Gagal unggah satu soal tidak membatalkan sisanya.
   */
  async function prosesGambarStimulusImport(soalList: Partial<Soal>[]): Promise<Partial<Soal>[]> {
    const hasil: Partial<Soal>[] = []
    for (const s of soalList) {
      const dataUrl = (s as any)._stimulusImage as string | undefined
      if (dataUrl && dataUrl.startsWith('data:image/')) {
        try {
          const res = await fetch(dataUrl)
          const blob = await res.blob()
          const gambarId = await unggahGambar(blob)
          const { _stimulusImage: _, ...rest } = s as any
          hasil.push({ ...rest, gambarId })
        } catch (err) {
          console.warn('Gagal unggah gambar stimulus:', err)
          const { _stimulusImage: _, ...rest } = s as any
          hasil.push(rest)
        }
      } else {
        const { _stimulusImage: _, ...rest } = s as any
        hasil.push(rest)
      }
    }
    return hasil
  }

  async function prosesImport(e: React.FormEvent) {
    e.preventDefault()
    if (!fileImport || !judulImport.trim()) return
    setBusy(true)
    setError('')
    setInfoImport('')
    try {
      const teks = await fileImport.text()
      const isJson = fileImport.name.toLowerCase().endsWith('.json') || teks.trim().startsWith('{') || teks.trim().startsWith('[')
      const hasil = isJson ? parseJsonImport(teks) : parseCsvImport(teks)

      const tanpaTp = !isTka && tpIdImport === VALUE_TANPA_TP
      const idsImp =
        !isTka && !tanpaTp
          ? tpIdsImport.length > 0
            ? tpIdsImport
            : tpIdImport
              ? [tpIdImport]
              : []
          : []
      const tpListImp = urutkanTpPrimary(
        idsImp.map((id) => tpList.find((t) => t.id === id)).filter(Boolean) as typeof tpList,
      )
      const tpDipilih = tpListImp[0] || null
      const materiDipilih = isTka ? materiIdImport.trim() : ''
      const galatMeta = isTka
        ? validasiMetadataTka(hasil.metadata, mapel, materiDipilih || null, {
            multiMateri: hasil.multiMateri,
            formatSumber: hasil.formatSumber,
          })
        : tanpaTp
          ? validasiMetadataTanpaTp(hasil.metadata, mapel)
          : tpListImp.length > 1
            ? validasiMetadataMultiTp(hasil.metadata, mapel, tpListImp)
            : validasiMetadata(hasil.metadata, mapel, tpDipilih)
      const semuaGalat = hasil.gagalParse ? [...hasil.galat] : [...galatMeta, ...hasil.galat]

      if (semuaGalat.length) {
        setError(semuaGalat.join('\n'))
        setBusy(false)
        return
      }
      if (hasil.soal.length === 0) {
        setError('Tidak ada soal valid yang dapat diimpor.')
        setBusy(false)
        return
      }

      // Unggah gambar stimulus (ekspor tka2026) sebelum simpan
      const soalDenganGambar = await prosesGambarStimulusImport(hasil.soal)

      // Multi-materi tka2026: pecah satu paket per tipeMateri (ANTIREGRESI §Import.Tka2026)
      if (isTka && hasil.multiMateri) {
        const kelompok = new Map<string, Partial<Soal>[]>()
        for (const s of soalDenganGambar) {
          const m = (s.tipeMateri || 'Tanpa materi').trim() || 'Tanpa materi'
          if (!kelompok.has(m)) kelompok.set(m, [])
          kelompok.get(m)!.push(s)
        }
        const idPaket: string[] = []
        let total = 0
        for (const [materi, daftar] of kelompok) {
          const judul = `${judulImport.trim()} — ${materi}`
          const id = await buatPaket({
            kelas: KELAS_TKA_BANK,
            mapel,
            judul,
            tipeMateri: materi === 'Tanpa materi' ? undefined : materi,
            namaGuru: profil?.nama,
          })
          await simpanPaket(id, {
            soal: daftar as any,
            ...(materi !== 'Tanpa materi' ? { tipeMateri: materi } : {}),
          })
          idPaket.push(id)
          total += daftar.length
        }
        setInfoImport(
          `Berhasil mengimpor ${total} soal ke ${idPaket.length} paket (per materi).` +
            (hasil.diperbaiki ? ' (Format JSON dirapikan otomatis.)' : '') +
            (hasil.formatSumber === 'tka2026' ? ' Format tka2026 dikonversi otomatis.' : ''),
        )
        setFormImport(false)
        setJudulImport('')
        setTpIdImport('')
        setMateriIdImport('')
        setFileImport(null)
        await muat()
        return
      }

      // Satu paket (mapel biasa / TKA satu materi)
      const materiPaket = isTka
        ? (materiDipilih || hasil.metadata.tipeMateri || '').trim()
        : undefined
      const soalImpor = isTka && materiPaket
        ? soalDenganGambar.map((s) => ({ ...s, tipeMateri: s.tipeMateri || materiPaket }))
        : soalDenganGambar
      const id = await buatPaket({
        kelas: lombaId ? KELAS_LOMBA_BANK : isTka ? KELAS_TKA_BANK : kelas,
        mapel,
        ...(lombaId ? { lombaId } : {}),
        judul: judulImport,
        tpId: isTka ? undefined : tpDipilih?.id,
        tpNomor: isTka ? undefined : tpDipilih?.nomorTp,
        tpNama: isTka ? undefined : tpDipilih?.namaTp,
        tpIds: isTka ? undefined : tpListImp.length ? tpListImp.map((t) => t.id) : undefined,
        tipeMateri: materiPaket,
        namaGuru: profil?.nama,
      })
      await simpanPaket(id, { soal: soalImpor as any, ...(materiPaket ? { tipeMateri: materiPaket } : {}) })

      setInfoImport(
        `Berhasil mengimpor ${soalImpor.length} soal ke paket baru.` +
          (hasil.diperbaiki ? ' (Format JSON dirapikan otomatis.)' : '') +
          (hasil.formatSumber === 'tka2026' ? ' Format tka2026 dikonversi otomatis.' : ''),
      )
      setFormImport(false)
      setJudulImport('')
      setTpIdImport('')
      setFileImport(null)
      navigate(`/kelas/${encodeURIComponent(ruangId)}/soal/${id}${qLomba}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses import.')
    } finally {
      setBusy(false)
    }
  }


  async function prosesImportKePaket(e: React.FormEvent) {
    e.preventDefault()
    if (!paketTargetImport || !fileImportKePaket) return
    setBusy(true)
    setError('')
    try {
      const teks = await fileImportKePaket.text()
      const isJson = fileImportKePaket.name.toLowerCase().endsWith('.json') || teks.trim().startsWith('{') || teks.trim().startsWith('[')
      const hasil = isJson ? parseJsonImport(teks) : parseCsvImport(teks)

      const paketTanpaTp = !isTka && !paketTargetImport.tpId
      const tpPaket = !isTka ? (tpList.find((t) => t.id === paketTargetImport.tpId) || null) : null
      const materiPaket = isTka ? (paketTargetImport.tipeMateri || '').trim() : ''
      // Import ke paket existing: multi-materi tka2026 ditolak (harus import paket baru)
      if (hasil.multiMateri) {
        setError(
          'File memuat beberapa materi (ekspor tka2026). Gunakan «Import paket baru» agar sistem memecah per materi, atau saring file per materi terlebih dahulu.',
        )
        setBusy(false)
        return
      }
      const galatMeta = isTka
        ? validasiMetadataTka(hasil.metadata, mapel, materiPaket || null, {
            multiMateri: false,
            formatSumber: hasil.formatSumber,
          })
        : paketTanpaTp
          ? validasiMetadataTanpaTp(hasil.metadata, mapel)
          : validasiMetadata(hasil.metadata, mapel, tpPaket)
      const semuaGalat = hasil.gagalParse ? [...hasil.galat] : [...galatMeta, ...hasil.galat]

      if (semuaGalat.length) {
        setError(semuaGalat.join('\n'))
        setBusy(false)
        return
      }
      if (hasil.soal.length === 0) {
        setError('Tidak ada soal valid yang dapat ditambahkan.')
        setBusy(false)
        return
      }

      const soalDenganGambar = await prosesGambarStimulusImport(hasil.soal)
      const tambahan = isTka && materiPaket
        ? soalDenganGambar.map((s) => ({ ...s, tipeMateri: s.tipeMateri || materiPaket }))
        : soalDenganGambar
      const soalBaru = [...(paketTargetImport.soal || []), ...tambahan]
      await simpanPaket(paketTargetImport.id, { soal: soalBaru as any })

      setInfoImport(
        `Berhasil menambahkan ${tambahan.length} soal ke paket «${paketTargetImport.judul}».` +
          (hasil.diperbaiki ? ' (Format JSON dirapikan otomatis.)' : '') +
          (hasil.formatSumber === 'tka2026' ? ' Format tka2026 dikonversi otomatis.' : ''),
      )
      setPaketTargetImport(null)
      setFileImportKePaket(null)
      await muat()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan soal.')
    } finally {
      setBusy(false)
    }
  }

  /* ---------- Periksa soal ganda (ANTIREGRESI §Soal.Ganda) ---------- */

  const dataGanda = useMemo(() => {
    if (!targetGanda) return null
    const soal: Soal[] = []
    const asal: PaketSoal[] = []
    for (const pk of targetGanda) {
      for (const so of pk.soal ?? []) {
        soal.push(so)
        asal.push(pk)
      }
    }
    return { soal, asal }
  }, [targetGanda])

  function bukaCekGanda(paketList: PaketSoal[]) {
    tutupSemuaForm()
    setError('')
    setInfoImport('')
    setTargetGanda(paketList)
  }

  async function terapkanHapusGanda(hasil: Soal[], dihapus: number) {
    if (!targetGanda) return
    const dipertahankan = new Set<Soal>(hasil)
    setTargetGanda(null)
    setBusy(true)
    setError('')
    try {
      let paketBerubah = 0
      for (const pk of targetGanda) {
        const soalBaru = (pk.soal ?? []).filter((so) => dipertahankan.has(so))
        if (soalBaru.length === (pk.soal ?? []).length) continue
        await simpanPaket(pk.id, { soal: soalBaru })
        paketBerubah += 1
      }
      setInfoImport(`${dihapus} soal ganda dihapus dari ${paketBerubah} paket.`)
      await muat()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus soal ganda.')
      await muat()
    } finally {
      setBusy(false)
    }
  }

  /* ---------- Export & gabungkan paket (ANTIREGRESI §Bank.Gabung) ---------- */

  function tutupSemuaForm() {
    setFormBuka(false)
    setFormImport(false)
    setFormExport(false)
    setPaketTargetImport(null)
    setFormGabung(false)
  }

  function eksporPaket(p: PaketSoal) {
    const h = buatExportJson({
      mapel: p.mapel,
      judul: p.judul,
      soal: p.soal ?? [],
      tipeMateri: p.tipeMateri,
      tpNama: p.tpNama,
    })
    unduhBerkasTeks(`bank-soal-${namaBerkasAman(p.mapel)}-${namaBerkasAman(p.judul)}.json`, h.isi)
    setError('')
    setInfoImport(
      `Mengunduh ${h.jumlahSoal} soal dari «${p.judul}».` +
        (h.jumlahBergambar > 0 ? ` ${h.jumlahBergambar} soal memakai gambar — gambar tidak ikut file JSON.` : ''),
    )
  }

  function bukaGabung() {
    tutupSemuaForm()
    setFormGabung(true)
    setTerpilih([])
    setJudulGabung('')
    setJudulGabungManual(false)
    setCariGabung('')
    setSertakanMapelLain(false)
    setError('')
    setInfoImport('')
  }

  /** Muat paket mapel TKA lainnya (kelas bank «6» + sisa 6A/6B) saat opsi lintas mapel dicentang. */
  async function aturMapelLain(aktif: boolean) {
    setSertakanMapelLain(aktif)
    if (!aktif || paketMapelLain.length > 0 || !isTka || lombaId) return
    setMuatMapelLain(true)
    try {
      const lain = MAPEL_TKA.filter((m) => m !== mapel)
      const hasil = await Promise.allSettled(lain.map((m) => daftarPaket(KELAS_TKA_BANK, m)))
      const gabung: PaketSoal[] = []
      for (const h of hasil) if (h.status === 'fulfilled') gabung.push(...h.value)
      setPaketMapelLain(gabung)
      if (hasil.every((h) => h.status === 'rejected')) setError('Gagal memuat paket dari mapel TKA lain.')
    } finally {
      setMuatMapelLain(false)
    }
  }

  function aturTerpilih(id: string) {
    setTerpilih((prev) => {
      const baru = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
      return baru
    })
  }

  const sumberGabung = useMemo(() => {
    const semua = [...(list ?? []), ...(sertakanMapelLain ? paketMapelLain : [])]
    return semua
  }, [list, sertakanMapelLain, paketMapelLain])

  const paketTerpilih = useMemo(() => {
    const peta = new Map(sumberGabung.map((p) => [p.id, p]))
    return terpilih.map((id) => peta.get(id)).filter((p): p is PaketSoal => !!p)
  }, [terpilih, sumberGabung])

  const hasilGabung = useMemo(
    () => gabungkanPaket(paketTerpilih, mapel, { mode: modeGanda, mirip: miripGabung }),
    [paketTerpilih, mapel, modeGanda, miripGabung],
  )

  // Judul usulan mengikuti pilihan selama belum diubah manual.
  useEffect(() => {
    if (!formGabung || judulGabungManual) return
    setJudulGabung(judulUsulan(paketTerpilih))
  }, [formGabung, judulGabungManual, paketTerpilih])

  const sumberGabungTersaring = useMemo(() => {
    const s = cariGabung.trim().toLowerCase()
    if (!s) return sumberGabung
    return sumberGabung.filter((p) => `${p.judul} ${p.mapel} ${p.tipeMateri ?? ''} ${p.tpNama ?? ''}`.toLowerCase().includes(s))
  }, [sumberGabung, cariGabung])

  function unduhGabungan() {
    if (paketTerpilih.length === 0) return
    const h = buatExportJson({
      mapel,
      judul: judulGabung.trim() || judulUsulan(paketTerpilih),
      soal: hasilGabung.soal,
      tipeMateri: hasilGabung.tipeMateri,
      tpNama: hasilGabung.tp?.tpNama,
    })
    unduhBerkasTeks(`bank-soal-gabungan-${namaBerkasAman(mapel)}-${namaBerkasAman(judulGabung || 'paket')}.json`, h.isi)
    setInfoImport(
      `Mengunduh ${h.jumlahSoal} soal gabungan.` +
        (h.jumlahBergambar > 0 ? ` ${h.jumlahBergambar} soal memakai gambar — gambar tidak ikut file JSON.` : ''),
    )
  }

  async function simpanGabungan(e: React.FormEvent) {
    e.preventDefault()
    if (hasilGabung.galat.length > 0 || !judulGabung.trim()) return
    setBusy(true)
    setError('')
    setInfoImport('')
    let idBaru = ''
    try {
      idBaru = await buatPaket({
        kelas: lombaId ? KELAS_LOMBA_BANK : isTka ? KELAS_TKA_BANK : kelas,
        mapel,
        ...(lombaId ? { lombaId } : {}),
        judul: judulGabung,
        tpId: hasilGabung.tp?.tpId,
        tpNomor: hasilGabung.tp?.tpNomor,
        tpNama: hasilGabung.tp?.tpNama,
        tipeMateri: hasilGabung.tipeMateri,
        namaGuru: profil?.nama,
      })
      await simpanPaket(idBaru, {
        soal: hasilGabung.soal,
        ...(hasilGabung.tipeMateri ? { tipeMateri: hasilGabung.tipeMateri } : {}),
      })
      navigate(`/kelas/${encodeURIComponent(ruangId)}/soal/${idBaru}${qLomba}`)
    } catch (err) {
      // Jangan tinggalkan paket kosong bila penyimpanan soal gagal.
      if (idBaru) await hapusPaket(idBaru).catch(() => undefined)
      setError(err instanceof Error ? err.message : 'Gagal menyimpan paket gabungan.')
      setBusy(false)
    }
  }

  function renderKartu(p: PaketSoal) {
    const jt = hitungTipe(p)
    const jk = hitungKompleksitas(p)
    const totalK = URUTAN_KOMPLEKSITAS.reduce((n, k) => n + (jk[k] ?? 0), 0)
    const tipeAda = URUTAN_TIPE.filter((t) => (jt[t] ?? 0) > 0)
    const urlEditor = `/kelas/${encodeURIComponent(ruangId)}/soal/${p.id}${qLomba}`
    const materi = (p.tipeMateri ?? '').trim()
    const labelTp = p.tpNama ? `TP ${p.tpNomor ? `${p.tpNomor} · ` : ''}${p.tpNama}` : ''
    const labelAtas = materi || labelTp || (isTka ? 'Materi belum diisi' : 'Tanpa TP')
    const atasKosong = !materi && !labelTp
    return (
      <li key={p.id} className={`pk-kartu pk-kartu--${p.status}`}>
        <div className="pk-utama">
          <div className="pk-atas">
            <span
              className={`pk-materi${atasKosong ? ' pk-materi--kosong' : ''}`}
              title={materi || p.tpNama || undefined}
            >
              {labelAtas}
            </span>
            <span className={`pk-status pk-status--${p.status}`}>{p.status === 'siap' ? 'Siap dipakai' : 'Draf'}</span>
          </div>

          <Link to={urlEditor} className="pk-judul" title={p.judul}>
            {p.judul}
          </Link>

          <div className="pk-angka">
            <div>
              <b>{p.jumlahSoal}</b>
              <span>soal</span>
            </div>
            <div>
              <b>{p.totalPoin}</b>
              <span>poin</span>
            </div>
            {totalK > 0 ? (
              <div className="pk-sebaran" aria-label="Sebaran tingkat kompleksitas soal">
                <div className="pk-sebaran-bar">
                  {URUTAN_KOMPLEKSITAS.filter((k) => (jk[k] ?? 0) > 0).map((k) => (
                    <i
                      key={k}
                      className={`pk-seg--${k.toLowerCase()}`}
                      style={{ flex: `${jk[k]} 1 0` }}
                      title={`${NAMA_KOMPLEKSITAS[k]}: ${jk[k]} soal`}
                    />
                  ))}
                </div>
                <div className="pk-sebaran-legenda">
                  {URUTAN_KOMPLEKSITAS.filter((k) => (jk[k] ?? 0) > 0).map((k) => (
                    <span key={k} className={`pk-lg--${k.toLowerCase()}`}>
                      {k} · {jk[k]}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="pk-sebaran pk-sebaran--kosong">Belum ada soal</div>
            )}
          </div>

          {tipeAda.length > 0 && (
            <div className="pk-chips" aria-label="Bentuk soal dalam paket">
              {tipeAda.map((t) => (
                <span key={t} className="pk-chip" title={NAMA_TIPE[t]}>
                  {LABEL_TIPE_PENDEK[t]} <b>{jt[t]}</b>
                </span>
              ))}
            </div>
          )}

          {p.status === 'draf' && (
            <p className="pk-catatan">
              {p.jumlahSoal === 0
                ? 'Belum ada soal. Buka editor untuk mulai menulis.'
                : 'Belum bisa dipakai di kuis. Buka editor, lalu ubah status menjadi Siap.'}
            </p>
          )}
        </div>

        <div className="pk-kaki">
          <span className="pk-waktu">Diubah {formatTanggal(p.updatedAt)}</span>
          <div className="pk-aksi">
            <button
              type="button"
              className="pk-btn pk-btn--bahaya"
              disabled={busy}
              onClick={() => void hapus(p)}
              aria-label={`Hapus paket ${p.judul}`}
            >
              Hapus
            </button>
            <button
              type="button"
              className="pk-btn"
              disabled={busy || (p.soal?.length ?? 0) < 2}
              onClick={() => bukaCekGanda([p])}
              title="Periksa dan hapus soal yang isinya sama di paket ini"
            >
              Cek ganda
            </button>
            <button
              type="button"
              className="pk-btn"
              disabled={busy || (p.soal?.length ?? 0) === 0}
              onClick={() => eksporPaket(p)}
              title="Unduh soal paket ini sebagai JSON"
            >
              Export
            </button>
            <button
              type="button"
              className="pk-btn"
              disabled={busy || (p.soal?.length ?? 0) === 0}
              title="Unduh kisi-kisi paket ini (Word)"
              onClick={() => {
                const d = kisiKisiDariPaket(p)
                unduhKisiKisiWord(d)
                if (d.tanpaIndikator > 0) alert(`Catatan: ${d.tanpaIndikator} dari ${d.rekap.jumlahSoal} soal belum punya indikator. Isi di editor soal pada kolom «Indikator soal».`)
              }}
            >
              Kisi-kisi
            </button>
            <button
              type="button"
              className="pk-btn"
              disabled={busy || (p.soal?.length ?? 0) === 0}
              title="Unduh kisi-kisi paket ini (Excel)"
              onClick={() => unduhKisiKisiXlsx(kisiKisiDariPaket(p))}
            >
              Kisi-kisi XLSX
            </button>
            <button
              type="button"
              className="pk-btn"
              disabled={busy}
              onClick={() => {
                setPaketTargetImport(p)
                setFormImport(false)
                setFormExport(false)
                setFormBuka(false)
                setFormGabung(false)
              }}
            >
              Import
            </button>
            {kelasTujuanTersedia.length > 0 && (
              <button
                type="button"
                className="pk-btn"
                disabled={busy || busySalin}
                title="Salin paket ini ke kelas paralel se-tingkat yang Anda ampu"
                onClick={() => {
                  setFormImport(false)
                  setFormExport(false)
                  setFormBuka(false)
                  setFormGabung(false)
                  setPaketTargetImport(null)
                  bukaSalinKelas(p)
                }}
              >
                Salin ke kelas
              </button>
            )}
            <Link to={urlEditor} className="pk-btn pk-btn--utama">
              Buka
            </Link>
          </div>
        </div>
      </li>
    )
  }

  return (
    <div className={`flex flex-col gap-4 ${kelasAksenMapel(mapel)}`}>

      {infoSalin && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
          {infoSalin}
        </div>
      )}

      {paketSalinKelas && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="salin-kelas-judul">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-5 shadow-xl">
            <div>
              <h2 id="salin-kelas-judul" className="text-base font-bold text-slate-900">Salin ke kelas paralel</h2>
              <p className="mt-1 text-sm text-slate-600">
                Paket «{paketSalinKelas.judul}» ({paketSalinKelas.jumlahSoal} soal) disalin ke rombel
                se-tingkat yang Anda ampu. Salinan berstatus <strong>draf</strong>. Nomor/nama TP
                ikut disalin sebagai petunjuk; hubungkan ulang TP di kelas tujuan bila perlu.
              </p>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">Kelas tujuan</legend>
              <div className="flex flex-wrap gap-2">
                {kelasTujuanTersedia.map((k) => {
                  const on = kelasTujuanSalin.includes(k)
                  return (
                    <button
                      key={k}
                      type="button"
                      className={`rounded-full border px-3 py-1 text-sm font-semibold ${on ? 'border-violet-600 bg-violet-600 text-white' : 'border-slate-200 bg-white text-slate-700'}`}
                      aria-pressed={on}
                      onClick={() => toggleKelasTujuan(k)}
                    >
                      {k}
                    </button>
                  )
                })}
              </div>
            </fieldset>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                className="lms-btn-secondary text-sm"
                disabled={busySalin}
                onClick={() => {
                  setPaketSalinKelas(null)
                  setKelasTujuanSalin([])
                }}
              >
                Batal
              </button>
              <button
                type="button"
                className="lms-btn-primary text-sm"
                disabled={busySalin || kelasTujuanSalin.length === 0}
                onClick={() => void prosesSalinKelas()}
              >
                {busySalin ? 'Menyalin…' : `Salin${kelasTujuanSalin.length ? ` (${kelasTujuanSalin.length})` : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {isTka && (
        <div
          className={
            'tka-panel-intro' +
            (mapel === 'TKA IPA'
              ? ' tka-panel-intro--ipa'
              : mapel === 'TKA Matematika'
                ? ' tka-panel-intro--mtk'
                : ' tka-panel-intro--bi')
          }
        >
          <div className="tka-panel-intro-text">
            <p className="tka-panel-intro-eyebrow">Bank soal TKA · {LABEL_MAPEL_TKA[mapel as keyof typeof LABEL_MAPEL_TKA] ?? mapel}</p>
            <p className="tka-panel-intro-lead">
              {mapel === 'TKA IPA'
                ? 'Kelompokkan paket per materi IPA (Fase B & C). Hanya bentuk PG, PG kompleks, dan benar–salah. Status Siap dipakai untuk menyusun kuis / try out.'
                : mapel === 'TKA Matematika'
                  ? 'Kelompokkan paket per materi Matematika. Hanya bentuk PG, PG kompleks, dan benar–salah. Status Siap dipakai untuk menyusun kuis / try out.'
                  : 'Kelompokkan paket per materi Bahasa Indonesia. Hanya bentuk PG, PG kompleks, dan benar–salah. Status Siap dipakai untuk menyusun kuis / try out.'}
            </p>
          </div>
          <div className="tka-panel-intro-pills" aria-hidden>
            <span>PG</span>
            <span>PGK</span>
            <span>B/S</span>
          </div>
        </div>
      )}
      {list !== null && list.length > 0 && (
        <div className="pk-ringkas" aria-label="Ringkasan bank soal">
          <div className="pk-ringkas-item">
            <b>{ringkasan.paket}</b>
            <span>Paket soal</span>
          </div>
          <div className="pk-ringkas-item">
            <b>{ringkasan.siap}</b>
            <span>Siap dipakai</span>
          </div>
          <div className="pk-ringkas-item">
            <b>{ringkasan.soalSiap}</b>
            <span>Soal siap</span>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="lms-search min-w-0 flex-1" style={{ maxWidth: '18rem' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="search"
            placeholder="Cari paket soal…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label="Cari paket soal"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="lms-btn-secondary" disabled={busy || (list ?? []).every((pk) => (pk.soal?.length ?? 0) === 0)}
            onClick={() => bukaCekGanda(list ?? [])} title="Periksa soal ganda di dalam dan antar paket ruang ini">
            Cek soal ganda
          </button>
          <button type="button" className="lms-btn-secondary" disabled={(list?.length ?? 0) < 2} onClick={bukaGabung}>
            Gabungkan paket
          </button>
          <button type="button" className="lms-btn-secondary" onClick={() => { setFormExport(true); setFormBuka(false); setFormImport(false); setFormGabung(false); setError("") }}>
            Unduh template
          </button>
          <button type="button" className="lms-btn-secondary" onClick={() => { setFormImport(true); setFormBuka(false); setFormExport(false); setFormGabung(false); setError("") }}>
            Import soal
          </button>
          <button type="button" className="lms-btn-primary" onClick={() => { setFormBuka((v) => !v); setFormImport(false); setFormExport(false); setFormGabung(false); setError("") }}>
            + Paket soal baru
          </button>
        </div>
      </div>

      {isTka && (
        <div className="pk-materi-bar" role="group" aria-label="Filter materi">
          <span className="pk-materi-label">Materi</span>
          <button
            type="button"
            className={`pk-materi-chip${filterMateri === '' ? ' pk-materi-chip--on' : ''}`}
            aria-pressed={filterMateri === ''}
            onClick={() => setFilterMateri('')}
          >
            Semua <i>{list?.length ?? 0}</i>
          </button>
          {materiTka.map((m) => {
            const n = hitungPerMateri.get(m) ?? 0
            return (
              <button
                key={m}
                type="button"
                className={`pk-materi-chip${filterMateri === m ? ' pk-materi-chip--on' : ''}${n === 0 ? ' pk-materi-chip--kosong' : ''}`}
                aria-pressed={filterMateri === m}
                onClick={() => setFilterMateri(filterMateri === m ? '' : m)}
              >
                {m} <i>{n}</i>
              </button>
            )
          })}
        </div>
      )}

      {/* Filter & grup — bantu merancang kuis dari bank */}
      <div className="paket-filter" role="search" aria-label="Filter dan kelompokkan bank soal">
        {isTka ? null : (
          <label className="paket-filter-field">
            <span>TP / materi</span>
            <select value={filterTp} onChange={(e) => setFilterTp(e.target.value)}>
              <option value="">Semua TP</option>
              <option value="__tanpa__">Tanpa TP</option>
              {tpList.map((t) => (
                <option key={t.id} value={t.id}>TP {t.nomorTp}. {t.namaTp}</option>
              ))}
            </select>
          </label>
        )}
        <label className="paket-filter-field">
          <span>Bentuk soal</span>
          <select value={filterTipe} onChange={(e) => setFilterTipe(e.target.value as '' | TipeSoal)}>
            <option value="">Semua bentuk</option>
            {tipePilihan.map((t) => (
              <option key={t} value={t}>{NAMA_TIPE[t]}</option>
            ))}
          </select>
        </label>
        <label className="paket-filter-field">
          <span>Kompleksitas</span>
          <select
            value={filterKompleksitas}
            onChange={(e) => setFilterKompleksitas(e.target.value as '' | KompleksitasSoal)}
          >
            <option value="">Semua level</option>
            {URUTAN_KOMPLEKSITAS.map((k) => (
              <option key={k} value={k}>{NAMA_KOMPLEKSITAS[k]}</option>
            ))}
          </select>
        </label>
        <label className="paket-filter-field">
          <span>Status</span>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as '' | 'draf' | 'siap')}>
            <option value="">Semua status</option>
            <option value="draf">Draf</option>
            <option value="siap">Siap</option>
          </select>
        </label>
        {!isTka && (
          <label className="paket-filter-field">
            <span>Kelompokkan</span>
            <select value={grupMode} onChange={(e) => setGrupMode(e.target.value as GrupMode)}>
              <option value="tidak">Tidak dikelompokkan</option>
              <option value="tp">Menurut TP / materi</option>
              <option value="tipe">Menurut bentuk soal</option>
              <option value="kompleksitas">Menurut kompleksitas</option>
            </select>
          </label>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 whitespace-pre-wrap">{error}</div>
      )}
      {infoImport && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">{infoImport}</div>
      )}

      {formBuka && (
        <form onSubmit={(e) => void buat(e)} className="materi-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">Paket soal baru</h3>
            <button type="button" className="lms-btn-ghost" onClick={() => setFormBuka(false)}>Batal</button>
          </div>
          <div className="materi-form-grid">
            <label className="materi-field">
              <span>Judul paket</span>
              <input
                required
                value={judul}
                maxLength={200}
                onChange={(e) => setJudul(e.target.value)}
                placeholder="Contoh: Latihan pecahan senilai"
              />
            </label>
            {isTka ? (
              <label className="materi-field">
                <span>Materi TKA</span>
                <select required value={materiId} onChange={(e) => setMateriId(e.target.value)}>
                  <option value="">— pilih materi —</option>
                  {materiTka.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="materi-field">
                <span>Tujuan Pembelajaran (opsional)</span>
                <select value={tpId} onChange={(e) => setTpId(e.target.value)}>
                  <option value="">— Tanpa TP (soal gabungan) —</option>
                  {tpList.map((t) => (
                    <option key={t.id} value={t.id}>TP {t.nomorTp}. {t.namaTp}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="mt-3 flex justify-end">
            <button type="submit" className="lms-btn-primary" disabled={busy || !judul.trim() || (isTka && !materiId.trim())}>
              {busy ? 'Membuat…' : 'Buat & buka editor'}
            </button>
          </div>
        </form>
      )}

      {formGabung && (
        <form onSubmit={(e) => void simpanGabungan(e)} className="materi-form gp-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">Gabungkan paket soal</h3>
            <button type="button" className="lms-btn-ghost" onClick={() => setFormGabung(false)}>Batal</button>
          </div>
          <p className="mb-3 text-sm text-slate-600">
            Centang dua paket atau lebih. Soal disalin ke <b>paket baru</b> (draf) menurut urutan centang; paket sumber
            tidak berubah. Bacaan, rumus, gambar, dan pembahasan ikut terbawa.
          </p>

          <div className="gp-alat">
            <input
              type="search"
              className="gp-cari"
              placeholder="Cari paket…"
              value={cariGabung}
              onChange={(e) => setCariGabung(e.target.value)}
              aria-label="Cari paket untuk digabungkan"
            />
            {isTka && !lombaId && (
              <label className="gp-cek">
                <input type="checkbox" checked={sertakanMapelLain} onChange={(e) => void aturMapelLain(e.target.checked)} />
                <span>Sertakan paket mapel TKA lain{muatMapelLain ? ' (memuat…)' : ''}</span>
              </label>
            )}
          </div>

          <ul className="gp-daftar" aria-label="Pilih paket sumber">
            {sumberGabungTersaring.length === 0 && <li className="gp-kosong">Tidak ada paket yang cocok.</li>}
            {sumberGabungTersaring.map((p) => {
              const urut = terpilih.indexOf(p.id)
              const lain = p.mapel !== mapel
              return (
                <li key={p.id}>
                  <label className={`gp-baris${urut >= 0 ? ' gp-baris--on' : ''}`}>
                    <input type="checkbox" checked={urut >= 0} onChange={() => aturTerpilih(p.id)} />
                    <span className="gp-urut" aria-hidden>{urut >= 0 ? urut + 1 : ''}</span>
                    <span className="gp-info">
                      <b>{p.judul}</b>
                      <small>
                        {lain ? `${LABEL_MAPEL_TKA[p.mapel as keyof typeof LABEL_MAPEL_TKA] ?? p.mapel} · ` : ''}
                        {(p.tipeMateri || p.tpNama || 'Tanpa materi/TP')} · {p.jumlahSoal} soal · {p.status === 'siap' ? 'Siap' : 'Draf'}
                      </small>
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>

          <div className="materi-form-grid mt-3">
            <label className="materi-field">
              <span>Judul paket gabungan</span>
              <input
                required
                value={judulGabung}
                maxLength={200}
                onChange={(e) => { setJudulGabung(e.target.value); setJudulGabungManual(true) }}
                placeholder="Contoh: Try Out 1 — gabungan"
              />
            </label>
            <label className="materi-field">
              <span>Jika ada soal ganda (isi sama)</span>
              <select value={modeGanda} onChange={(e) => setModeGanda(e.target.value as ModeGanda)}>
                <option value="lewati">Lewati — pertahankan versi paket pertama</option>
                <option value="timpa">Timpa — pakai versi paket terakhir</option>
                <option value="tidak">Masukkan semua (jangan cek)</option>
              </select>
            </label>
            {modeGanda !== 'tidak' && (
              <label className="gp-cek gp-cek--blok">
                <input type="checkbox" checked={miripGabung} onChange={(e) => setMiripGabung(e.target.checked)} />
                <span>Anggap soal yang mirip (≥ 90%, angka sama) sebagai ganda</span>
              </label>
            )}
          </div>

          {paketTerpilih.length > 0 && (
            <div className="gp-ringkas" aria-live="polite">
              <b>{hasilGabung.soal.length}</b> soal akan masuk dari {paketTerpilih.length} paket
              {hasilGabung.dilewati > 0 ? ` · ${hasilGabung.dilewati} soal ganda ${modeGanda === 'timpa' ? 'ditimpa' : 'dilewati'}` : ''}
              {hasilGabung.tipeMateri ? ` · materi: ${hasilGabung.tipeMateri}` : ''}
            </div>
          )}
          {hasilGabung.galat.length > 0 && paketTerpilih.length > 0 && (
            <ul className="gp-pesan gp-pesan--galat">{hasilGabung.galat.map((g) => <li key={g}>{g}</li>)}</ul>
          )}
          {hasilGabung.peringatan.length > 0 && (
            <ul className="gp-pesan">{hasilGabung.peringatan.map((g) => <li key={g}>{g}</li>)}</ul>
          )}

          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="lms-btn-secondary"
              disabled={busy || paketTerpilih.length === 0 || hasilGabung.soal.length === 0}
              onClick={unduhGabungan}
            >
              Unduh JSON gabungan
            </button>
            <button
              type="submit"
              className="lms-btn-primary"
              disabled={busy || hasilGabung.galat.length > 0 || !judulGabung.trim()}
            >
              {busy ? 'Menyimpan…' : 'Gabungkan & buka editor'}
            </button>
          </div>
        </form>
      )}

      {dataGanda && (
        <SoalGandaDialog
          soal={dataGanda.soal}
          keterangan={(_, i) => dataGanda.asal[i].judul}
          onTutup={() => setTargetGanda(null)}
          onTerapkan={(hasil, dihapus) => void terapkanHapusGanda(hasil, dihapus)}
        />
      )}

      {formExport && (
        <div className="materi-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">Unduh template soal</h3>
            <button type="button" className="lms-btn-ghost" onClick={() => setFormExport(false)}>Batal</button>
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {isTka
              ? 'Template TKA berisi satu materi yang Anda pilih. Isi soal (pg / pgk / bs), lalu impor kembali.'
              : 'Pilih Tujuan Pembelajaran utama, atau «Tanpa TP» bila soal tidak terikat TP. Untuk beberapa TP sekaligus, centang TP tambahan di daftar di bawah (nama TP ditampilkan lengkap). Isi soal di template, lalu impor kembali.'}
          </p>
          <div className="materi-form-grid">
            {isTka ? (
              <label className="materi-field">
                <span>Pilih materi</span>
                <select value={materiIdExport} onChange={(e) => setMateriIdExport(e.target.value)} required>
                  <option value="">— pilih materi —</option>
                  {materiTka.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <label className="materi-field">
                  <span>Pilih TP</span>
                  <select
                    value={tpIdExport}
                    onChange={(e) => {
                      const v = e.target.value
                      setTpIdExport(v)
                      if (v === VALUE_TANPA_TP || !v) setTpIdsExport([])
                      else setTpIdsExport([v])
                    }}
                    required={tpIdsExport.length === 0}
                  >
                    <option value="">— pilih TP —</option>
                    <option value={VALUE_TANPA_TP}>Tanpa TP (soal gabungan beberapa TP)</option>
                    {tpList.map((t) => (
                      <option key={t.id} value={t.id}>
                        TP {t.nomorTp}. {t.namaTp}
                      </option>
                    ))}
                  </select>
                </label>
                {tpIdExport && tpIdExport !== VALUE_TANPA_TP && tpList.length > 1 && (
                  <div className="materi-field materi-field--full">
                    <span>Multi-TP (opsional)</span>
                    <p className="text-xs text-slate-600" style={{ margin: '0 0 0.5rem', lineHeight: 1.45 }}>
                      Centang TP yang ikut tercakup di template. Primary = pilihan di atas. Saat impor, centang himpunan yang sama.
                    </p>
                    <div
                      style={{
                        maxHeight: '14rem',
                        overflowY: 'auto',
                        overflowX: 'hidden',
                        border: '1px solid #e2e8f0',
                        borderRadius: '0.75rem',
                        background: '#fff',
                        width: '100%',
                      }}
                    >
                      {tpList.map((t) => {
                        const on = tpIdsExport.includes(t.id)
                        return (
                          <div
                            key={t.id}
                            role="checkbox"
                            aria-checked={on}
                            tabIndex={0}
                            onClick={() => {
                              setTpIdsExport((prev) => {
                                const next = on ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                                if (next.length === 1) setTpIdExport(next[0])
                                if (next.length === 0) setTpIdExport('')
                                return next
                              })
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault()
                                ;(e.currentTarget as HTMLElement).click()
                              }
                            }}
                            style={{
                              display: 'grid',
                              gridTemplateColumns: '1.25rem minmax(0, 1fr)',
                              columnGap: '0.65rem',
                              alignItems: 'start',
                              padding: '0.55rem 0.75rem',
                              borderBottom: '1px solid #f1f5f9',
                              cursor: 'pointer',
                              background: on ? '#f5f3ff' : '#ffffff',
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={on}
                              readOnly
                              tabIndex={-1}
                              aria-hidden
                              style={{ marginTop: '0.15rem', width: '1rem', height: '1rem' }}
                            />
                            <span
                              style={{
                                display: 'block',
                                fontSize: '0.875rem',
                                lineHeight: 1.45,
                                color: '#0f172a',
                                whiteSpace: 'normal',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              <strong style={{ color: '#5b21b6' }}>TP {t.nomorTp}.</strong> {t.namaTp || 'Tanpa nama'}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                    {tpIdsExport.length > 1 && (
                      <p className="text-xs font-semibold" style={{ marginTop: '0.4rem', color: '#6d28d9' }}>
                        Terpilih {tpIdsExport.length} TP untuk template.
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <button type="button" className="lms-btn-secondary" disabled={isTka ? !materiIdExport : !(tpIdExport || tpIdsExport.length)} onClick={() => unduhTemplate('csv')}>
              Unduh CSV (Excel)
            </button>
            <button type="button" className="lms-btn-primary" disabled={isTka ? !materiIdExport : !(tpIdExport || tpIdsExport.length)} onClick={() => unduhTemplate('json')}>
              Unduh JSON
            </button>
          </div>
        </div>
      )}

      {formImport && (
        <form onSubmit={(e) => void prosesImport(e)} className="materi-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">Import soal ke paket baru</h3>
            <button type="button" className="lms-btn-ghost" onClick={() => { setFormImport(false); setError(""); setInfoImport(""); setFileImport(null) }}>Batal</button>
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {isTka
              ? 'Masukkan judul paket. Materi boleh dikosongkan: sistem membaca materi dari file. File ekspor tka2026 yang memuat beberapa materi akan dipecah otomatis menjadi satu paket per materi. Bila Anda memilih materi di form, file harus cocok dengan materi itu (kecuali multi-materi).'
              : 'Masukkan judul paket dan pilih TP — atau «Tanpa TP» untuk soal gabungan beberapa TP. Dengan TP: file harus memuat mata pelajaran dan TP yang sama (satu TP saja). Tanpa TP: file harus dari template «Tanpa TP» (tidak memuat TP). Jika tidak sesuai, impor ditolak.'}
          </p>
          <div className="materi-form-grid">
            <label className="materi-field">
              <span>Judul paket</span>
              <input
                required
                value={judulImport}
                maxLength={200}
                onChange={(e) => setJudulImport(e.target.value)}
                placeholder={isTka ? 'Contoh: Latihan Bilangan — paket 1' : 'Contoh: Bank soal pecahan — TP 1'}
              />
            </label>
            {isTka ? (
              <label className="materi-field">
                <span>Materi TKA (opsional)</span>
                <select value={materiIdImport} onChange={(e) => setMateriIdImport(e.target.value)}>
                  <option value="">— Otomatis dari file (satu atau multi materi) —</option>
                  {materiTka.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </label>
            ) : (
              <>
              <div className="materi-field">
                <span>Tujuan Pembelajaran</span>
                <select
                  value={tpIdImport}
                  onChange={(e) => {
                    const v = e.target.value
                    setTpIdImport(v)
                    if (v === VALUE_TANPA_TP || !v) setTpIdsImport([])
                    else setTpIdsImport([v])
                  }}
                  required={tpIdsImport.length === 0}
                >
                  <option value="">— pilih TP —</option>
                  <option value={VALUE_TANPA_TP}>Tanpa TP (soal gabungan beberapa TP)</option>
                  {tpList.map((t) => (
                    <option key={t.id} value={t.id}>
                      TP {t.nomorTp}. {t.namaTp}
                    </option>
                  ))}
                </select>
              </div>
              {tpIdImport && tpIdImport !== VALUE_TANPA_TP && tpList.length > 1 && (
                <div className="materi-field materi-field--full">
                  <span>Multi-TP (opsional)</span>
                  <p className="text-xs text-slate-600" style={{ margin: '0 0 0.5rem', lineHeight: 1.45 }}>
                    Centang TP lain agar paket multi-TP (selaras metadata file template).
                  </p>
                  <div
                    style={{
                      maxHeight: '14rem',
                      overflowY: 'auto',
                      overflowX: 'hidden',
                      border: '1px solid #e2e8f0',
                      borderRadius: '0.75rem',
                      background: '#fff',
                      width: '100%',
                    }}
                  >
                    {tpList.map((t) => {
                      const on = tpIdsImport.includes(t.id)
                      return (
                        <div
                          key={t.id}
                          role="checkbox"
                          aria-checked={on}
                          tabIndex={0}
                          onClick={() => {
                            setTpIdsImport((prev) => {
                              const next = on ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                              if (next.length === 1) setTpIdImport(next[0])
                              if (next.length === 0) setTpIdImport('')
                              return next
                            })
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              ;(e.currentTarget as HTMLElement).click()
                            }
                          }}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '1.25rem minmax(0, 1fr)',
                            columnGap: '0.65rem',
                            alignItems: 'start',
                            padding: '0.55rem 0.75rem',
                            borderBottom: '1px solid #f1f5f9',
                            cursor: 'pointer',
                            background: on ? '#f5f3ff' : '#ffffff',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            readOnly
                            tabIndex={-1}
                            aria-hidden
                            style={{ marginTop: '0.15rem', width: '1rem', height: '1rem' }}
                          />
                          <span
                            style={{
                              display: 'block',
                              fontSize: '0.875rem',
                              lineHeight: 1.45,
                              color: '#0f172a',
                              whiteSpace: 'normal',
                              overflowWrap: 'anywhere',
                            }}
                          >
                            <strong style={{ color: '#5b21b6' }}>TP {t.nomorTp}.</strong> {t.namaTp || 'Tanpa nama'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                  {tpIdsImport.length > 1 && (
                    <p className="text-xs font-semibold" style={{ marginTop: '0.4rem', color: '#6d28d9' }}>
                      Terpilih {tpIdsImport.length} TP untuk paket.
                    </p>
                  )}
                </div>
              )}
              </>
            )}
            <label className="materi-field materi-field--full">
              <span>File JSON atau CSV</span>
              <input
                type="file"
                accept=".json,.csv,application/json,text/csv"
                onChange={(e) => { setFileImport(e.target.files?.[0] ?? null); setError(""); setInfoImport("") }}
                required
              />
            </label>
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="submit"
              className="lms-btn-primary"
              disabled={busy || !judulImport.trim() || (!isTka && !tpIdImport && tpIdsImport.length === 0) || !fileImport}
            >
              {busy ? 'Memproses…' : 'Impor & buka editor'}
            </button>
          </div>
        </form>
      )}

      
      {paketTargetImport && (
        <form onSubmit={(e) => void prosesImportKePaket(e)} className="materi-form">
          <div className="materi-form-head">
            <h3 className="text-sm font-semibold text-slate-900">Tambah soal ke paket «{paketTargetImport.judul}»</h3>
            <button type="button" className="lms-btn-ghost" onClick={() => setPaketTargetImport(null)}>Batal</button>
          </div>
          <p className="mb-3 text-sm text-slate-600">
            {!isTka && !paketTargetImport.tpId
              ? 'Paket ini tanpa TP: gunakan file dari template «Tanpa TP» (file tidak boleh memuat TP; mata pelajaran boleh dikosongkan, bila diisi harus sama). '
              : 'File harus memuat mata pelajaran dan TP yang sama dengan paket ini. '}
            Soal akan ditambahkan ke paket yang sudah ada (bukan diganti).
          </p>
          <div className="materi-form-grid">
            <label className="materi-field materi-field--full">
              <span>File JSON atau CSV</span>
              <input
                type="file"
                accept=".json,.csv,application/json,text/csv"
                onChange={(e) => setFileImportKePaket(e.target.files?.[0] ?? null)}
                required
              />
            </label>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="lms-btn-ghost" onClick={() => setPaketTargetImport(null)}>Batal</button>
            <button type="submit" className="lms-btn-primary" disabled={busy || !fileImportKePaket}>
              {busy ? 'Menambahkan…' : 'Tambahkan soal'}
            </button>
          </div>
        </form>
      )}

      {list === null && <div className="lms-empty">Memuat bank soal…</div>}
      {list !== null && list.length === 0 && !error && (
        <div className="pk-kosong">
          <b>Belum ada paket soal</b>
          <p>
            {isTka
              ? 'Mulai dari satu materi: tulis soal langsung di editor, atau impor dari template JSON/CSV. Paket berstatus Siap bisa dipakai menyusun kuis dan try out.'
              : 'Buat paket pertama: ketik soal sendiri, tambahkan gambar, lalu uji dengan pratinjau.'}
          </p>
          <div className="pk-kosong-aksi">
            <button type="button" className="pk-btn pk-btn--utama" onClick={() => { setFormBuka(true); setFormImport(false); setFormExport(false); setError('') }}>
              + Paket soal baru
            </button>
            <button type="button" className="pk-btn" onClick={() => { setFormImport(true); setFormBuka(false); setFormExport(false); setError('') }}>
              Import soal
            </button>
          </div>
        </div>
      )}
      {list !== null && list.length > 0 && tersaring.length === 0 && (
        <div className="lms-empty">
          <p className="font-medium text-slate-700">Tidak ada paket yang cocok</p>
          <p className="mt-1">Ubah filter atau kata kunci pencarian.</p>
        </div>
      )}

      {grupList.map((g) => (
        <div key={g.kunci} className="pk-grup">
          {g.label && (
            <h3 className="pk-grup-judul">
              {g.label}
              <span className="pk-grup-jumlah">{g.item.length} paket</span>
            </h3>
          )}
          <ul className="pk-grid">
            {g.item.map((p) => renderKartu(p))}
          </ul>
        </div>
      ))}
    </div>
  )
}
