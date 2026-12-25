import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore'
import {
  deleteObject,
  getDownloadURL,
  ref,
  uploadBytes,
  uploadBytesResumable,
} from 'firebase/storage'
import { auth, db, storage } from './firebase'
import type {
  JenisMateri,
  MateriBlok,
  MateriHalaman,
  MateriLms,
} from '../types/materi'
import {
  BATAS_BLOK_PER_HALAMAN,
  BATAS_HALAMAN_PER_MATERI,
  BATAS_KONTEN_HTML,
  BATAS_TP_PER_MATERI,
  BATAS_UKURAN,
} from '../types/materi'
import { bersihHtmlLengkap, bersihHtmlMateri, htmlKosong, siapkanSimpanHtml, htmlButuhDokumenPenuh } from './html'
import { normalisasiKelasList } from './kelasLms'

function koleksi() {
  return collection(db, 'lms_materi')
}


/**
 * Normalisasi field TP untuk simpan.
 * - Menerima tpIds (preferensi) atau tpId tunggal (kompatibilitas).
 * - Primary = elemen pertama (untuk grouping & denormalisasi).
 * - Dokumen lama tanpa tpIds tetap valid (klien baca tpId saja).
 */
export function normalisasiTpFields(input: {
  tpId?: string
  tpIds?: string[]
  tpNomor?: number
  tpNama?: string
  tpList?: { id: string; nomorTp: number; namaTp: string }[]
}): {
  tpId?: string
  tpIds?: string[]
  tpNomor?: number
  tpNama?: string
} {
  let ids: string[] = []
  if (Array.isArray(input.tpIds) && input.tpIds.length > 0) {
    ids = [...new Set(input.tpIds.map(String).filter(Boolean))]
  } else if (input.tpId) {
    ids = [String(input.tpId)]
  }
  if (ids.length > BATAS_TP_PER_MATERI) {
    throw new Error(`Maksimal ${BATAS_TP_PER_MATERI} Tujuan Pembelajaran per materi.`)
  }
  if (ids.length === 0) {
    return {}
  }
  const primaryId = ids[0]
  const list = input.tpList || []
  const primary = list.find((t) => t.id === primaryId)
  return {
    tpId: primaryId,
    tpIds: ids,
    tpNomor: primary ? primary.nomorTp : input.tpNomor,
    tpNama: primary ? primary.namaTp : input.tpNama,
  }
}


export async function daftarMateri(kelas: string, mapel: string): Promise<MateriLms[]> {
  const k = String(kelas).toUpperCase()
  const map = new Map<string, MateriLms>()

  async function tarik(qRef: ReturnType<typeof query>) {
    const snap = await getDocs(qRef)
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>
      if (!map.has(d.id)) map.set(d.id, { ...data, id: d.id } as MateriLms)
    }
  }

  // 1) milik kelas ini (legacy + utama)
  try {
    await tarik(
      query(koleksi(), where('kelas', '==', k), where('mapel', '==', mapel), orderBy('urutan', 'asc')),
    )
  } catch {
    await tarik(query(koleksi(), where('kelas', '==', k), where('mapel', '==', mapel)))
  }

  // 2) dibagikan ke kelas ini (kelasList). Sertakan mapel agar selaras kuis/tugas
  // dan siap jika rules materi diperketat nanti. ANTIREGRESI §128.
  try {
    const snap = await getDocs(
      query(koleksi(), where('mapel', '==', mapel), where('kelasList', 'array-contains', k)),
    )
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>
      if (!map.has(d.id)) map.set(d.id, { ...data, id: d.id } as MateriLms)
    }
  } catch (e) {
    console.warn('daftarMateri kelasList', e)
  }

  const list = [...map.values()]
  list.sort((a, b) => (a.urutan ?? 0) - (b.urutan ?? 0))
  return list
}


/** Materi milik satu lomba × mapel (kelas bank LB). */
export async function daftarMateriLomba(lombaId: string, mapel: string): Promise<MateriLms[]> {
  if (!lombaId) return []
  const snap = await getDocs(
    query(koleksi(), where('lombaId', '==', lombaId), where('mapel', '==', mapel)),
  )
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as MateriLms)
  list.sort((a, b) => (a.urutan ?? 0) - (b.urutan ?? 0))
  return list
}

export async function ambilMateri(id: string): Promise<MateriLms | null> {
  const snap = await getDoc(doc(db, 'lms_materi', id))
  if (!snap.exists()) return null
  return { id: snap.id, ...snap.data() } as MateriLms
}

export function ekstrakYoutubeId(url: string): string | null {
  try {
    const u = new URL(url.trim())
    if (u.hostname.includes('youtu.be')) {
      return u.pathname.slice(1).split('/')[0] || null
    }
    if (u.hostname.includes('youtube.com')) {
      const v = u.searchParams.get('v')
      if (v) return v
      const parts = u.pathname.split('/')
      const embed = parts.indexOf('embed')
      if (embed >= 0 && parts[embed + 1]) return parts[embed + 1]
      const shorts = parts.indexOf('shorts')
      if (shorts >= 0 && parts[shorts + 1]) return parts[shorts + 1]
    }
  } catch {
    /* ignore */
  }
  return null
}

function jenisDariFile(file: File): JenisMateri {
  if (file.type === 'application/pdf') return 'pdf'
  if (file.type.startsWith('image/')) return 'gambar'
  if (file.type.startsWith('video/')) return 'video'
  const nama = (file.name || '').toLowerCase()
  if (
    file.type === 'text/html' ||
    file.type === 'application/xhtml+xml' ||
    nama.endsWith('.html') ||
    nama.endsWith('.htm')
  ) {
    return 'html'
  }
  throw new Error('Jenis file tidak didukung. Gunakan PDF, gambar, video, atau HTML.')
}

function cekUkuran(file: File, jenis: JenisMateri | 'gambarHalaman') {
  if (jenis === 'html') {
    // Batas karakter setelah dibaca sebagai teks; cek kasar di sini
    if (file.size > BATAS_KONTEN_HTML * 2) {
      throw new Error(`File HTML melebihi batas praktis (~${Math.round(BATAS_KONTEN_HTML / 1000)} KB karakter).`)
    }
    return
  }
  const batas =
    jenis === 'video'
      ? BATAS_UKURAN.video
      : jenis === 'pdf'
        ? BATAS_UKURAN.pdf
        : jenis === 'gambarHalaman'
          ? BATAS_UKURAN.gambarHalaman
          : BATAS_UKURAN.gambar
  if (file.size > batas) {
    const mb = Math.round(batas / (1024 * 1024))
    throw new Error(`Ukuran file melebihi batas ${mb} MB.`)
  }
}

export type MateriBaruInput = {
  kelas: string
  mapel: string
  judul: string
  deskripsi?: string
  bab?: string
  /** TP utama (kompatibilitas). Lebih baik isi tpIds. */
  tpId?: string
  tpNomor?: number
  tpNama?: string
  /** Semua TP yang dihubungkan (satu tema/bab bisa >1 TP). */
  tpIds?: string[]
  urutan?: number
  /** Untuk youtube / tautan */
  url?: string
  jenisTautan?: 'youtube' | 'tautan'
  /** Untuk unggah file (PDF/gambar/video/HTML) */
  file?: File
  /**
   * Konten HTML mentah (paste) — diprioritaskan jika diisi.
   * Akan dibersihkan dengan bersihHtmlLengkap (gambar eksternal tetap utuh).
   */
  kontenHtml?: string
  namaGuru?: string
  /** Scope modul Lomba — disimpan di dokumen untuk query & rules. */
  lombaId?: string
}

export async function tambahMateri(input: MateriBaruInput): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const kelas = String(input.kelas).toUpperCase()
  const mapel = input.mapel.trim()
  const judul = input.judul.trim()
  if (!judul) throw new Error('Judul wajib diisi.')

  let jenis: JenisMateri
  let url: string | undefined
  let storagePath: string | undefined
  let fileName: string | undefined
  let contentType: string | undefined
  let ukuran: number | undefined
  let kontenHtml: string | undefined

  // 1) Paste / kode HTML langsung
  // Modul interaktif (style/script/details/svg) disimpan utuh via siapkanSimpanHtml.
  // Cuplikan sederhana tetap bisa lewat jalur yang sama — viewer pilih iframe vs inline.
  if (input.kontenHtml && input.kontenHtml.trim()) {
    jenis = 'html'
    const simpan = siapkanSimpanHtml(input.kontenHtml)
    if (!simpan || (!htmlButuhDokumenPenuh(simpan) && htmlKosong(bersihHtmlLengkap(simpan)))) {
      throw new Error('Konten HTML kosong. Pastikan ada teks, gambar, atau struktur materi.')
    }
    if (simpan.length > BATAS_KONTEN_HTML) {
      throw new Error(
        `Konten HTML terlalu panjang (maks. ~${Math.round(BATAS_KONTEN_HTML / 1000)} KB karakter).`,
      )
    }
    kontenHtml = simpan
  } else if (input.file) {
    jenis = jenisDariFile(input.file)
    cekUkuran(input.file, jenis)
    if (jenis === 'html') {
      // Baca teks file HTML, jangan unggah biner ke Storage
      const teks = await input.file.text()
      const simpan = siapkanSimpanHtml(teks)
      if (!simpan || (!htmlButuhDokumenPenuh(simpan) && htmlKosong(bersihHtmlLengkap(simpan)))) {
        throw new Error('File HTML kosong atau tidak berisi konten yang dapat ditampilkan.')
      }
      if (simpan.length > BATAS_KONTEN_HTML) {
        throw new Error(
          `File HTML terlalu panjang (maks. ~${Math.round(BATAS_KONTEN_HTML / 1000)} KB karakter).`,
        )
      }
      kontenHtml = simpan
      fileName = input.file.name
      contentType = 'text/html'
      ukuran = input.file.size
    } else {
      const aman = input.file.name.replace(/[^\w.\-()+ ]/g, '_').slice(0, 80)
      const stamp = Date.now()
      storagePath = `lms/materi/${kelas}/${stamp}_${aman}`
      const r = ref(storage, storagePath)
      await uploadBytes(r, input.file, { contentType: input.file.type })
      url = await getDownloadURL(r)
      fileName = input.file.name
      contentType = input.file.type
      ukuran = input.file.size
    }
  } else if (input.url && input.jenisTautan === 'youtube') {
    const yt = ekstrakYoutubeId(input.url)
    if (!yt) throw new Error('Tautan YouTube tidak dikenali.')
    jenis = 'youtube'
    url = `https://www.youtube.com/watch?v=${yt}`
  } else if (input.url) {
    jenis = 'tautan'
    url = input.url.trim()
    try {
      new URL(url)
    } catch {
      throw new Error('URL tidak valid.')
    }
  } else {
    throw new Error('Unggah file, isi tautan, atau tempel kode HTML.')
  }

  const payload: Record<string, unknown> = {
    kelas,
    kelasList: normalisasiKelasList(kelas),
    mapel,
    judul,
    jenis,
    urutan: typeof input.urutan === 'number' ? input.urutan : Date.now(),
    dibuatOleh: uid,
    dibuatOlehNama: input.namaGuru || '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  // Modul Lomba: rules (lombaKontenBoleh) WAJIB melihat lombaId di dokumen — ANTIREGRESI §Lomba.10.
  if (input.lombaId) payload.lombaId = input.lombaId
  if (input.deskripsi?.trim()) payload.deskripsi = input.deskripsi.trim()
  if (input.bab?.trim()) payload.bab = input.bab.trim()
  {
    const tp = normalisasiTpFields(input)
    if (tp.tpId) {
      payload.tpId = tp.tpId
      payload.tpIds = tp.tpIds
      if (typeof tp.tpNomor === 'number') payload.tpNomor = tp.tpNomor
      if (tp.tpNama) payload.tpNama = tp.tpNama
    }
  }
  if (url) payload.url = url
  if (storagePath) payload.storagePath = storagePath
  if (fileName) payload.fileName = fileName
  if (contentType) payload.contentType = contentType
  if (typeof ukuran === 'number') payload.ukuran = ukuran
  if (kontenHtml) payload.kontenHtml = kontenHtml

  const refDoc = await addDoc(koleksi(), payload)
  return refDoc.id
}

/** Buat id stabil untuk halaman / blok (cukup unik di klien). */
export function idBaru(prefix = 'h'): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export function halamanKosong(urutan = 0): MateriHalaman {
  return {
    id: idBaru('h'),
    judul: '',
    urutan,
    blok: [{ id: idBaru('b'), tipe: 'teks', html: '' }],
  }
}

export function normalisasiHalaman(list: MateriHalaman[] | undefined): MateriHalaman[] {
  if (!Array.isArray(list) || list.length === 0) {
    return [halamanKosong(0)]
  }
  if (list.length > BATAS_HALAMAN_PER_MATERI) {
    throw new Error(`Maksimal ${BATAS_HALAMAN_PER_MATERI} halaman per materi.`)
  }
  return list.map((h, i) => {
    const blok = Array.isArray(h.blok) ? h.blok : []
    if (blok.length > BATAS_BLOK_PER_HALAMAN) {
      throw new Error(`Maksimal ${BATAS_BLOK_PER_HALAMAN} blok per halaman.`)
    }
    const bersih: MateriBlok[] = []
    for (const b of blok) {
      if (!b || typeof b !== 'object') continue
      if (b.tipe === 'teks') {
        const html = bersihHtmlMateri(b.html)
        if (htmlKosong(html) && blok.length > 1) continue
        bersih.push({ id: b.id || idBaru('b'), tipe: 'teks', html })
      } else if (b.tipe === 'gambar') {
        const url = typeof b.url === 'string' ? b.url.trim() : ''
        if (/^data:/i.test(url)) {
          // Gambar base64 tidak boleh masuk dokumen Firestore (batas 1 MiB) — harus lewat Storage.
          throw new Error(
            'Ada gambar yang belum diunggah ke penyimpanan (masih berupa data base64). Unggah ulang gambarnya atau ganti dengan url https.',
          )
        }
        const petunjuk =
          typeof b.petunjukGambar === 'string' ? b.petunjukGambar.trim().slice(0, 2000) : ''
        if (!url && !petunjuk) continue
        // Jangan kirim field undefined ke Firestore (addDoc/updateDoc menolak).
        const item: Extract<MateriBlok, { tipe: 'gambar' }> = {
          id: b.id || idBaru('b'),
          tipe: 'gambar',
          url: url || '',
        }
        if (typeof b.storagePath === 'string' && b.storagePath.trim()) {
          item.storagePath = b.storagePath.trim()
        }
        const alt = typeof b.alt === 'string' ? b.alt.trim() : ''
        if (alt) item.alt = alt
        const caption = typeof b.caption === 'string' ? b.caption.trim() : ''
        if (caption) item.caption = caption
        if (petunjuk) item.petunjukGambar = petunjuk
        bersih.push(item)
      } else if (b.tipe === 'video' || b.tipe === 'audio') {
        const url = typeof b.url === 'string' ? b.url.trim() : ''
        if (!url) continue // placeholder kosong dibuang (seperti gambar tanpa url)
        if (!/^https:\/\//i.test(url)) {
          // blob:/data:/http: tidak boleh masuk dokumen — media harus lewat Storage atau tautan https.
          throw new Error(
            `Ada blok ${b.tipe} yang belum diunggah ke penyimpanan atau tautannya bukan https. Unggah ulang atau perbaiki tautannya.`,
          )
        }
        const id = b.id || idBaru('b')
        const caption = typeof b.caption === 'string' ? b.caption.trim().slice(0, 300) : ''
        const storagePath =
          typeof b.storagePath === 'string' && b.storagePath.trim() ? b.storagePath.trim() : ''
        const contentType =
          typeof b.contentType === 'string' && b.contentType.trim() ? b.contentType.trim() : ''
        if (b.tipe === 'video') {
          const sumber = b.sumber === 'youtube' ? 'youtube' : 'unggah'
          if (sumber === 'youtube' && !ekstrakYoutubeId(url)) {
            throw new Error('Tautan YouTube pada blok video tidak dikenali. Periksa tautannya.')
          }
          const item: Extract<MateriBlok, { tipe: 'video' }> = { id, tipe: 'video', sumber, url }
          if (storagePath && sumber === 'unggah') item.storagePath = storagePath
          if (contentType) item.contentType = contentType
          if (caption) item.caption = caption
          bersih.push(item)
        } else {
          const item: Extract<MateriBlok, { tipe: 'audio' }> = { id, tipe: 'audio', url }
          if (storagePath) item.storagePath = storagePath
          if (contentType) item.contentType = contentType
          if (caption) item.caption = caption
          bersih.push(item)
        }
      }
    }
    if (bersih.length === 0) {
      bersih.push({ id: idBaru('b'), tipe: 'teks', html: '' })
    }
    const judulH = (h.judul || '').trim().slice(0, 80)
    const halamanOut: MateriHalaman = {
      id: h.id || idBaru('h'),
      urutan: typeof h.urutan === 'number' ? h.urutan : i,
      blok: bersih,
    }
    if (judulH) halamanOut.judul = judulH
    return halamanOut
  })
}

function kumpulkanStoragePath(halaman: MateriHalaman[]): string[] {
  const out: string[] = []
  for (const h of halaman) {
    for (const b of h.blok) {
      if ((b.tipe === 'gambar' || b.tipe === 'video' || b.tipe === 'audio') && b.storagePath) {
        out.push(b.storagePath)
      }
    }
  }
  return out
}

export type MateriHalamanInput = {
  kelas: string
  mapel: string
  judul: string
  deskripsi?: string
  bab?: string
  /** TP utama (kompatibilitas). Lebih baik isi tpIds. */
  tpId?: string
  tpNomor?: number
  tpNama?: string
  /** Semua TP yang dihubungkan (satu tema/bab bisa >1 TP). */
  tpIds?: string[]
  urutan?: number
  namaGuru?: string
  halaman: MateriHalaman[]
  /** Scope modul Lomba — WAJIB bila kelas bank LB (ANTIREGRESI §Lomba.10). */
  lombaId?: string
}

/** Buat materi jenis halaman (konten multi-halaman). */
export async function tambahMateriHalaman(input: MateriHalamanInput): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const kelas = String(input.kelas).toUpperCase()
  const mapel = input.mapel.trim()
  const judul = input.judul.trim()
  if (!judul) throw new Error('Judul wajib diisi.')
  // TP wajib hanya di mapel kelas biasa. Lomba (lombaId) / konteks tanpa TP: boleh kosong.
  // Minimal satu TP: tpIds atau tpId.
  const adaTp = (Array.isArray(input.tpIds) && input.tpIds.length > 0) || Boolean(input.tpId)
  if (!input.lombaId && !adaTp) {
    throw new Error('Tujuan Pembelajaran wajib dipilih.')
  }

  const halaman = normalisasiHalaman(input.halaman)

  const payload: Record<string, unknown> = {
    kelas,
    kelasList: normalisasiKelasList(kelas),
    mapel,
    judul,
    jenis: 'halaman' as JenisMateri,
    halaman,
    urutan: typeof input.urutan === 'number' ? input.urutan : Date.now(),
    dibuatOleh: uid,
    dibuatOlehNama: input.namaGuru || '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }
  // Modul Lomba: rules (lombaKontenBoleh) WAJIB melihat lombaId di dokumen — ANTIREGRESI §Lomba.10.
  if (input.lombaId) payload.lombaId = input.lombaId
  if (input.deskripsi?.trim()) payload.deskripsi = input.deskripsi.trim()
  if (input.bab?.trim()) payload.bab = input.bab.trim()
  {
    const tp = normalisasiTpFields(input)
    if (tp.tpId) {
      payload.tpId = tp.tpId
      payload.tpIds = tp.tpIds
      if (typeof tp.tpNomor === 'number') payload.tpNomor = tp.tpNomor
      if (tp.tpNama) payload.tpNama = tp.tpNama
    }
  }

  const refDoc = await addDoc(koleksi(), payload)
  return refDoc.id
}

/**
 * Buat materi multi-gambar berurutan (jenis `halaman`).
 * Setiap file gambar menjadi satu halaman dengan satu blok gambar.
 * Urutan = urutan file yang dipilih pengguna.
 * Dipakai dari form File saat >1 gambar dipilih — seragam untuk mapel, TKA, lomba.
 */
export async function tambahMateriGambarBerurutan(input: {
  kelas: string
  mapel: string
  judul: string
  deskripsi?: string
  bab?: string
  tpId?: string
  tpNomor?: number
  tpNama?: string
  tpIds?: string[]
  urutan?: number
  namaGuru?: string
  files: File[]
  lombaId?: string
}): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const files = input.files.filter((f) => f && f.type.startsWith('image/'))
  if (files.length === 0) {
    throw new Error('Pilih minimal satu file gambar.')
  }
  if (files.length > BATAS_HALAMAN_PER_MATERI) {
    throw new Error(`Maksimal ${BATAS_HALAMAN_PER_MATERI} gambar per materi.`)
  }
  // Pastikan semua yang dikirim adalah gambar (bukan PDF/video tercampur).
  if (files.length !== input.files.length) {
    throw new Error(
      'Mode beberapa gambar hanya untuk file gambar. Untuk PDF/video unggah satu per satu.',
    )
  }

  const kelas = String(input.kelas).toUpperCase()
  const mapel = input.mapel.trim()
  const judul = input.judul.trim()
  if (!judul) throw new Error('Judul wajib diisi.')
  const adaTp = (Array.isArray(input.tpIds) && input.tpIds.length > 0) || Boolean(input.tpId)
  if (!input.lombaId && !adaTp) {
    throw new Error('Tujuan Pembelajaran wajib dipilih.')
  }

  const halaman: MateriHalaman[] = []
  for (let i = 0; i < files.length; i++) {
    const file = files[i]
    const { url, storagePath } = await unggahGambarHalaman(kelas, file)
    const nama = file.name.replace(/\.[^.]+$/, '').slice(0, 80)
    halaman.push({
      id: idBaru('h'),
      judul: nama || `Halaman ${i + 1}`,
      urutan: i,
      blok: [
        {
          id: idBaru('b'),
          tipe: 'gambar',
          url,
          storagePath,
          alt: nama || `Gambar ${i + 1}`,
        },
      ],
    })
  }

  return tambahMateriHalaman({
    kelas,
    mapel,
    judul,
    deskripsi: input.deskripsi,
    bab: input.bab,
    tpId: input.tpId,
    tpNomor: input.tpNomor,
    tpNama: input.tpNama,
    tpIds: input.tpIds,
    urutan: input.urutan,
    namaGuru: input.namaGuru,
    halaman,
    lombaId: input.lombaId,
  })
}

/** Perbarui metadata + halaman materi jenis halaman. */
export async function simpanMateriHalaman(
  id: string,
  input: Omit<MateriHalamanInput, 'kelas' | 'mapel' | 'namaGuru'> & {
    kelas?: string
    mapel?: string
  },
): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const judul = input.judul.trim()
  if (!judul) throw new Error('Judul wajib diisi.')
  // Saat update: TP boleh kosong jika dokumen Lomba (tidak punya kewajiban TP).
  // Klien mengirim tpId hanya bila dipilih; jangan paksa di sini.

  const halaman = normalisasiHalaman(input.halaman)

  const payload: Record<string, unknown> = {
    judul,
    jenis: 'halaman',
    halaman,
    updatedAt: serverTimestamp(),
  }
  if (input.deskripsi?.trim()) payload.deskripsi = input.deskripsi.trim()
  else payload.deskripsi = null
  if (input.bab?.trim()) payload.bab = input.bab.trim()
  else payload.bab = null
  {
    const tp = normalisasiTpFields(input)
    if (tp.tpId) {
      payload.tpId = tp.tpId
      payload.tpIds = tp.tpIds
      if (typeof tp.tpNomor === 'number') payload.tpNomor = tp.tpNomor
      if (tp.tpNama) payload.tpNama = tp.tpNama
    } else {
      payload.tpId = null
      payload.tpIds = null
      payload.tpNomor = null
      payload.tpNama = null
    }
  }

  await updateDoc(doc(db, 'lms_materi', id), payload)
}


/**
 * Optimasi gambar materi untuk smartphone (prioritas ukuran file kecil, tetap terbaca).
 * - Sisi terpanjang maks. 1200px (cukup tajam di HP retina ~2× layar 360–430 CSS px)
 * - WebP q≈0.72, fallback JPEG q≈0.78; turunkan kualitas bertahap bila > target byte
 * - PNG/transparan → canvas putih (materi sekolah jarang butuh alpha)
 */
const MAKS_SISI_GAMBAR_HALAMAN = 1200
/** Sudah di bawah ini + dimensi kecil → tidak diproses ulang. */
const LEWATI_KOMPRES_BAWAH = 120 * 1024
/** Target ukuran setelah kompres (byte); kualitas diturunkan bertahap bila melebihi. */
const TARGET_BYTE_GAMBAR_HALAMAN = 180 * 1024

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality))
}

async function siapkanGambarHalaman(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) return file
  try {
    const bitmap = await createImageBitmap(file)
    const w0 = bitmap.width
    const h0 = bitmap.height
    if (w0 < 1 || h0 < 1) {
      bitmap.close()
      return file
    }
    const sisi = Math.max(w0, h0)
    const perluResize = sisi > MAKS_SISI_GAMBAR_HALAMAN
    const sudahKecil =
      file.size <= LEWATI_KOMPRES_BAWAH && !perluResize && file.type !== 'image/png'
    if (sudahKecil) {
      bitmap.close()
      return file
    }

    const scale = perluResize ? MAKS_SISI_GAMBAR_HALAMAN / sisi : 1
    const w = Math.max(1, Math.round(w0 * scale))
    const h = Math.max(1, Math.round(h0 * scale))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(bitmap, 0, 0, w, h)
    bitmap.close()

    // WebP dulu (lebih hemat), lalu JPEG; turunkan q bila masih besar
    const percobaan: { type: string; qualities: number[] }[] = [
      { type: 'image/webp', qualities: [0.72, 0.64, 0.55] },
      { type: 'image/jpeg', qualities: [0.78, 0.7, 0.62] },
    ]

    let terbaik: Blob | null = null
    for (const { type, qualities } of percobaan) {
      for (const q of qualities) {
        const blob = await canvasToBlob(canvas, type, q)
        if (!blob || blob.size === 0) continue
        if (!terbaik || blob.size < terbaik.size) terbaik = blob
        if (blob.size <= TARGET_BYTE_GAMBAR_HALAMAN) {
          return blob
        }
      }
      if (terbaik && terbaik.type === type && terbaik.size < file.size) {
        // WebP sudah cukup baik meski di atas target — pakai, jangan buang waktu JPEG lebih besar
        if (type === 'image/webp' && terbaik.size <= TARGET_BYTE_GAMBAR_HALAMAN * 1.35) {
          return terbaik
        }
      }
    }

    if (terbaik && (terbaik.size < file.size || perluResize)) return terbaik
    return file
  } catch {
    return file
  }
}

/** Unggah gambar untuk blok halaman. Mengembalikan url + storagePath. */
export async function unggahGambarHalaman(
  kelas: string,
  file: File,
): Promise<{ url: string; storagePath: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Hanya file gambar yang diizinkan.')
  }
  cekUkuran(file, 'gambarHalaman')
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const siap = await siapkanGambarHalaman(file)
  cekUkuran(
    new File([siap], file.name, { type: siap.type || 'image/jpeg' }),
    'gambarHalaman',
  )

  const k = String(kelas).toUpperCase()
  const base = file.name.replace(/\.[^.]+$/, '') || 'gambar'
  const aman = base.replace(/[^\w.\-()+ ]/g, '_').slice(0, 80)
  const stamp = Date.now()
  const ext = siap.type === 'image/jpeg' ? 'jpg' : siap.type === 'image/webp' ? 'webp' : 'img'
  const storagePath = `lms/materi/${k}/halaman_${stamp}_${aman}.${ext}`
  const r = ref(storage, storagePath)
  await uploadBytes(r, siap, { contentType: siap.type || 'image/jpeg' })
  const url = await getDownloadURL(r)
  return { url, storagePath }
}

/** Unggah data URL (hasil generate AI) ke Storage materi halaman. */
export async function unggahDataUrlHalaman(
  kelas: string,
  dataUrl: string,
  namaFile = 'ilustrasi-ai.webp',
): Promise<{ url: string; storagePath: string }> {
  if (!dataUrl.startsWith('data:image/')) {
    throw new Error('Data gambar AI tidak valid.')
  }
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')

  const res = await fetch(dataUrl)
  let blob = await res.blob()
  if (blob.size > BATAS_UKURAN.gambarHalaman || Math.max(0, blob.size) > LEWATI_KOMPRES_BAWAH) {
    const asFile = new File([blob], namaFile, { type: blob.type || 'image/webp' })
    blob = await siapkanGambarHalaman(asFile)
  }
  if (blob.size > BATAS_UKURAN.gambarHalaman) {
    throw new Error('Gambar AI terlalu besar setelah generate.')
  }
  const k = String(kelas).toUpperCase()
  const aman = namaFile.replace(/[^\w.\-()+ ]/g, '_').slice(0, 80)
  const stamp = Date.now()
  const storagePath = `lms/materi/${k}/halaman_${stamp}_${aman}`
  const r = ref(storage, storagePath)
  const contentType = blob.type || 'image/webp'
  await uploadBytes(r, blob, { contentType })
  const url = await getDownloadURL(r)
  return { url, storagePath }
}

const TIPE_VIDEO_OK = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime']
const TIPE_AUDIO_OK = [
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
]
const EKS_VIDEO: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime' }
const EKS_AUDIO: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  weba: 'audio/webm',
}

/** Tipe konten file media; browser kadang mengosongkan `file.type` (mis. .m4a) → tebak dari ekstensi. */
export function tipeKontenMedia(file: File, jenis: 'video' | 'audio'): string {
  const ok = jenis === 'video' ? TIPE_VIDEO_OK : TIPE_AUDIO_OK
  if (file.type && ok.includes(file.type)) return file.type
  const eks = (file.name.split('.').pop() || '').toLowerCase()
  return (jenis === 'video' ? EKS_VIDEO : EKS_AUDIO)[eks] || ''
}

/**
 * Unggah video/audio untuk blok halaman ke `lms/materi/{KELAS}/…` (storage.rules: video < 50 MB, audio < 15 MB).
 * Siswa membuka lewat download URL bertoken (tanpa melewati rules).
 */
export async function unggahMediaHalaman(
  kelas: string,
  file: File,
  jenis: 'video' | 'audio',
  onProgres?: (persen: number) => void,
): Promise<{ url: string; storagePath: string; contentType: string }> {
  const contentType = tipeKontenMedia(file, jenis)
  if (!contentType) {
    throw new Error(
      jenis === 'video'
        ? 'Format video tidak didukung. Gunakan MP4 (disarankan), WebM, OGV, atau MOV.'
        : 'Format audio tidak didukung. Gunakan MP3 (disarankan), M4A, AAC, WAV, atau OGG.',
    )
  }
  const batas = jenis === 'video' ? BATAS_UKURAN.video : BATAS_UKURAN.audio
  if (file.size >= batas) {
    throw new Error(`Ukuran ${jenis} melebihi batas ${Math.round(batas / (1024 * 1024))} MB. Kecilkan dulu filenya.`)
  }
  if (!auth.currentUser?.uid) throw new Error('Anda harus masuk terlebih dahulu.')
  const k = String(kelas).toUpperCase()
  const base = file.name.replace(/\.[^.]+$/, '') || jenis
  const aman = base.replace(/[^\w.\-()+ ]/g, '_').slice(0, 80)
  const eks = (file.name.split('.').pop() || (jenis === 'video' ? 'mp4' : 'mp3')).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5)
  const storagePath = `lms/materi/${k}/${jenis}_${Date.now()}_${aman}.${eks || 'bin'}`
  const r = ref(storage, storagePath)
  const tugas = uploadBytesResumable(r, file, { contentType })
  await new Promise<void>((resolve, reject) => {
    tugas.on(
      'state_changed',
      (snap) => onProgres?.(snap.totalBytes ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0),
      reject,
      () => resolve(),
    )
  })
  const url = await getDownloadURL(r)
  return { url, storagePath, contentType }
}

async function hapusStoragePaths(paths: string[]) {
  await Promise.all(
    paths.map(async (p) => {
      try {
        await deleteObject(ref(storage, p))
      } catch {
        /* file mungkin sudah hilang */
      }
    }),
  )
}

export async function hapusMateri(m: MateriLms): Promise<void> {
  const paths: string[] = []
  if (m.storagePath) paths.push(m.storagePath)
  if (m.jenis === 'halaman' && Array.isArray(m.halaman)) {
    paths.push(...kumpulkanStoragePath(m.halaman))
  }
  if (paths.length) await hapusStoragePaths(paths)
  await deleteDoc(doc(db, 'lms_materi', m.id))
}

export async function ubahUrutan(id: string, urutan: number): Promise<void> {
  await updateDoc(doc(db, 'lms_materi', id), { urutan, updatedAt: serverTimestamp() })
}

/** Hapus file Storage yang tidak lagi dipakai setelah edit (best-effort). */
export async function bersihkanGambarYatim(
  sebelumnya: MateriHalaman[] | undefined,
  sesudah: MateriHalaman[],
): Promise<void> {
  const sebelum = new Set(kumpulkanStoragePath(sebelumnya || []))
  const tetap = new Set(kumpulkanStoragePath(sesudah))
  const yatim = [...sebelum].filter((p) => !tetap.has(p))
  if (yatim.length) await hapusStoragePaths(yatim)
}


/**
 * Atur daftar kelas yang boleh membaca materi (selain kelas utama).
 * `kelasListBaru` harus sudah difilter UI ke paralel se-tingkat yang diampu;
 * rules juga menegakkan lmsTulisMapelKelas per kelas.
 */
export async function aturBerbagiMateri(
  id: string,
  kelasUtama: string,
  kelasListBaru: string[],
): Promise<void> {
  const list = normalisasiKelasList(kelasUtama, kelasListBaru)
  await updateDoc(doc(db, 'lms_materi', id), {
    kelasList: list,
    updatedAt: serverTimestamp(),
  })
}


/** Id dokumen sampul tingkat kelompok TP. */
export function idSampulTp(kelas: string, mapel: string, kunci: string): string {
  const raw = `${String(kelas).toUpperCase()}__${mapel}__${kunci}`
  return raw.replace(/[\/#?\[\]]/g, '_').slice(0, 700)
}

/** Simpan / hapus sampul kosmetik pada dokumen materi. */
export async function setSampulKartuMateri(
  materiId: string,
  url: string | null,
): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')
  await updateDoc(doc(db, 'lms_materi', materiId), {
    sampulKartuUrl: url && url.trim() ? url.trim() : null,
    updatedAt: serverTimestamp(),
  })
}

/**
 * Sampul kartu TP (kelompok). Koleksi `lms_sampul_tp`.
 * Kunci = `tp:…` | `bab:…` | `tanpa-tp`.
 */
export async function setSampulKartuTp(input: {
  kelas: string
  mapel: string
  kunci: string
  url: string | null
}): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')
  const id = idSampulTp(input.kelas, input.mapel, input.kunci)
  const refDoc = doc(db, 'lms_sampul_tp', id)
  if (!input.url || !input.url.trim()) {
    try {
      await deleteDoc(refDoc)
    } catch {
      /* dok belum ada */
    }
    return
  }
  await setDoc(
    refDoc,
    {
      kelas: String(input.kelas).toUpperCase(),
      mapel: input.mapel,
      kunci: input.kunci,
      url: input.url.trim(),
      updatedAt: serverTimestamp(),
      updatedBy: uid,
    },
    { merge: true },
  )
}

export async function muatSampulTpMap(
  kelas: string,
  mapel: string,
): Promise<Record<string, string>> {
  try {
    const q = query(
      collection(db, 'lms_sampul_tp'),
      where('kelas', '==', String(kelas).toUpperCase()),
      where('mapel', '==', mapel),
    )
    const snap = await getDocs(q)
    const out: Record<string, string> = {}
    snap.forEach((d) => {
      const data = d.data()
      if (data.kunci && data.url && typeof data.url === 'string') {
        out[String(data.kunci)] = data.url
      }
    })
    return out
  } catch {
    return {}
  }
}

/** Unggah file gambar sebagai sampul kartu. */
export async function unggahSampulKartu(
  kelas: string,
  file: File,
): Promise<{ url: string; storagePath: string }> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Hanya file gambar yang diizinkan.')
  }
  return unggahGambarHalaman(kelas, file)
}


/** Kunci dokumen sampul kartu ruang (daftar mapel). */
export const KUNCI_SAMPUL_RUANG = 'ruang'

/**
 * Muat sampul kartu ruang untuk beberapa kelas.
 * Key hasil: `${kelas}__${mapel}` (kelas upper).
 */
export async function muatSampulRuangMap(
  daftarKelas: string[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  const unik = [...new Set(daftarKelas.map((k) => String(k).toUpperCase()).filter(Boolean))]
  if (unik.length === 0) return out
  try {
    // Satu query per kelas (indeks kelas + mapel sudah ada pola TP).
    await Promise.all(
      unik.map(async (kelas) => {
        const q = query(
          collection(db, 'lms_sampul_tp'),
          where('kelas', '==', kelas),
          where('kunci', '==', KUNCI_SAMPUL_RUANG),
        )
        const snap = await getDocs(q)
        snap.forEach((d) => {
          const data = d.data()
          if (data.mapel && data.url && typeof data.url === 'string') {
            out[`${kelas}__${data.mapel}`] = data.url
          }
        })
      }),
    )
  } catch {
    /* rules belum / kosong */
  }
  return out
}

export async function setSampulKartuRuang(input: {
  kelas: string
  mapel: string
  url: string | null
}): Promise<void> {
  return setSampulKartuTp({
    kelas: input.kelas,
    mapel: input.mapel,
    kunci: KUNCI_SAMPUL_RUANG,
    url: input.url,
  })
}
