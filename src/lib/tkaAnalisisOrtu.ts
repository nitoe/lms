/**
 * Bangun & kelola snapshot analisis hasil TKA untuk portal orang tua.
 *
 * - Pratinjau: bangun di memori (tanpa tulis Firestore).
 * - Draf / published: tulis ke lms_tka_analisis_ortu.
 * - Mapel digabung (publish BI tidak menghapus MTK yang sudah ada).
 * - Stimulus: HTML aman (tabel) + teks polos; gambar soal dari lms_gambar → data URL
 *   terkompres (~720px / ~48KB) agar snapshot muat di Firestore (portal tidak baca lms_gambar).
 *
 * ANTIREGRESI §Tka.AnalisisOrtu — snapshot stabil; nomor soal = urutanCetakSoal.
 */
import DOMPurify from 'dompurify'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  type DocumentData,
} from 'firebase/firestore'
import { auth, db } from './firebase'
import {
  teksJawabanAnalisis,
  teksKunciAnalisis,
} from './exportAnalisisKuis'
import { ambilGambar } from './gambar'
import { ambilPaket } from './soal'
import { updateKuis } from './kuis'
import { bersihHtmlStimulus, stimulusKeHtml, teksPolos } from './html'
import { skorKe100, type JawabanKuis } from './jawabanKuis'
import { urutanCetakSoal } from './urutanCetakSoal'
import type { SoalKuis, TahapTryOutTka } from '../types/kuis'
import type { MapelOrtuTka } from '../types/tkaPublikasi'
import { LABEL_MAPEL_ORTU } from '../types/tkaPublikasi'
import type {
  MapelAnalisisOrtu,
  SoalAnalisisOrtu,
  StatusSoalAnalisisOrtu,
  TkaAnalisisOrtuDok,
} from '../types/tkaAnalisisOrtu'
import { idTkaAnalisisOrtu } from '../types/tkaAnalisisOrtu'
import type { MapelTkaNama } from './tkaAkses'

const MAPEL_TKA_KE_ORTU: Record<MapelTkaNama, MapelOrtuTka> = {
  'TKA Bahasa Indonesia': 'BI',
  'TKA Matematika': 'MTK',
  'TKA IPA': 'IPA',
}

/** Stem + pernyataan/opsi/pasangan — BS/PG sering butuh >480. */
const BATAS_TEKS_SOAL = 1600
const BATAS_STIMULUS = 1600
/**
 * Optimasi gambar snapshot ortu (bukan bank asli).
 * Target kecil agar 20–40 butir + tabel masih muat di dokumen Firestore (1 MiB).
 * Sisi maks ~720 px, sasaran ~48 KB karakter data URL.
 */
const SISI_MAKS_SNAPSHOT = 720
const SASARAN_GAMBAR_SNAPSHOT = 48_000
/** Hard ceiling — di atas ini dianggap gagal kompres. */
const BATAS_GAMBAR_DATA_URL = 90_000

function potongTeks(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.45 ? slice.slice(0, sp) : slice) + '…'
}

/**
 * Teks polos stimulus yang menghargai tabel (sel dipisah « · », baris dipisah newline).
 * Dipakai hanya sebagai fallback bila stimulusHtml kosong.
 */
function teksPolosStimulus(html: string | undefined): string {
  if (!html) return ''
  try {
    const el = document.createElement('div')
    el.innerHTML = html
    el.querySelectorAll('br').forEach((n) => n.replaceWith(document.createTextNode('\n')))
    el.querySelectorAll('td, th').forEach((cell) => {
      const txt = (cell.textContent || '').trim()
      cell.textContent = txt ? `${txt} · ` : ''
    })
    el.querySelectorAll('tr').forEach((tr) => {
      tr.appendChild(document.createTextNode('\n'))
    })
    el.querySelectorAll('p, li, div, h1, h2, h3, h4').forEach((n) => {
      n.appendChild(document.createTextNode('\n'))
    })
    return (el.textContent || '')
      .replace(/[ \t]+/g, ' ')
      .replace(/ ·\s*\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/\s+·\s*$/gm, '')
      .trim()
  } catch {
    return teksPolos(html)
  }
}

/**
 * Stimulus untuk ortu: tabel + img (src https / data:) agar bacaan numerasi & ilustrasi
 * di dalam stimulus HTML tetap tampil. Tanpa style/script/event.
 */
export function bersihHtmlStimulusOrtu(html: string | undefined): string {
  if (!html) return ''
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'b',
      'em',
      'i',
      'u',
      's',
      'sub',
      'sup',
      'ul',
      'ol',
      'li',
      'span',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'th',
      'td',
      'caption',
      'img',
    ],
    ALLOWED_ATTR: [
      'colspan',
      'rowspan',
      'scope',
      'dir',
      'lang',
      'src',
      'alt',
      'width',
      'height',
      'loading',
      'referrerpolicy',
    ],
    ALLOWED_URI_REGEXP: /^(?:(?:https?|data):)/i,
  })
}

/**
 * Tentukan status butir dari detail jawaban + skor.
 * Pola selaras exportAnalisisKuis (StatusHasilSoal) tapi enum ringkas untuk ortu.
 */
export function statusSoalDariDetail(
  detail:
    | { benar?: boolean; skor?: number; butuhManual?: boolean; dinilaiManual?: boolean }
    | undefined,
  skorMaks: number,
  jawabAda: boolean,
): StatusSoalAnalisisOrtu {
  if (!jawabAda) return 'kosong'
  if (detail?.butuhManual && !detail?.dinilaiManual) return 'manual'
  if (detail?.dinilaiManual) {
    const skor = Number(detail.skor) || 0
    if (skorMaks <= 0) return 'manual'
    if (skor >= skorMaks) return 'benar'
    if (skor <= 0) return 'salah'
    return 'sebagian'
  }
  if (detail?.benar === true) return 'benar'
  if (detail?.benar === false) {
    const skor = Number(detail.skor) || 0
    if (skor > 0 && skor < skorMaks) return 'sebagian'
    return 'salah'
  }
  const skor = Number(detail?.skor) || 0
  if (skorMaks <= 0) return 'kosong'
  if (skor >= skorMaks) return 'benar'
  if (skor <= 0) return 'salah'
  return 'sebagian'
}

/**
 * Muat data URL → canvas → WebP/JPEG lebih kecil untuk snapshot ortu.
 * Tidak mengubah dokumen lms_gambar (hanya salinan di analisis).
 */
async function kompresDataUrlSnapshot(dataUrl: string): Promise<string | undefined> {
  if (!dataUrl.startsWith('data:image/')) return undefined
  // Sudah cukup kecil — tidak perlu re-encode (hemat CPU pratinjau batch).
  if (dataUrl.length <= SASARAN_GAMBAR_SNAPSHOT) return dataUrl

  const img = await new Promise<HTMLImageElement | null>((resolve) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => resolve(null)
    el.src = dataUrl
  })
  if (!img || !img.naturalWidth || !img.naturalHeight) return undefined

  const maxSisi = Math.max(img.naturalWidth, img.naturalHeight)
  let skala = Math.min(1, SISI_MAKS_SNAPSHOT / maxSisi)

  const encode = (sk: number, mutu: number): string | null => {
    const w = Math.max(1, Math.round(img.naturalWidth * sk))
    const h = Math.max(1, Math.round(img.naturalHeight * sk))
    try {
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return null
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, w, h)
      ctx.drawImage(img, 0, 0, w, h)
      let url = canvas.toDataURL('image/webp', mutu)
      if (!url.startsWith('data:image/webp')) {
        url = canvas.toDataURL('image/jpeg', mutu)
      }
      if (!url.startsWith('data:image/') || url.length < 200) return null
      return url
    } catch {
      return null
    }
  }

  for (let putaran = 0; putaran < 7; putaran++) {
    for (const mutu of [0.72, 0.6, 0.5, 0.4, 0.32]) {
      const r = encode(skala, mutu)
      if (r && r.length <= SASARAN_GAMBAR_SNAPSHOT) return r
      if (r && r.length <= BATAS_GAMBAR_DATA_URL) {
        // Cadangan: simpan versi di bawah hard ceiling meski di atas sasaran.
        // Putaran berikutnya mungkin lebih kecil; simpan kandidat terbaik di akhir.
      }
    }
    skala *= 0.78
  }

  // Ambil hasil terbaik di bawah hard ceiling
  skala = Math.min(1, SISI_MAKS_SNAPSHOT / maxSisi)
  let terbaik: string | undefined
  for (let putaran = 0; putaran < 7; putaran++) {
    for (const mutu of [0.55, 0.42, 0.32, 0.25]) {
      const r = encode(skala, mutu)
      if (!r) continue
      if (r.length <= SASARAN_GAMBAR_SNAPSHOT) return r
      if (r.length <= BATAS_GAMBAR_DATA_URL) {
        if (!terbaik || r.length < terbaik.length) terbaik = r
      }
    }
    skala *= 0.75
  }
  return terbaik
}

async function resolveGambarDataUrl(gambarId: string | undefined): Promise<string | undefined> {
  if (!gambarId) return undefined
  try {
    const data = await ambilGambar(gambarId)
    if (!data || typeof data !== 'string') return undefined
    if (!data.startsWith('data:image/')) return undefined
    const kecil = await kompresDataUrlSnapshot(data)
    if (kecil) return kecil
    // Jangan buang gambar: pakai asli bila masih di bawah hard ceiling.
    if (data.length <= BATAS_GAMBAR_DATA_URL) return data
    // Terlalu besar untuk embed portal — biarkan kosong; pratinjau LMS tetap pakai gambarId.
    return undefined
  } catch {
    return undefined
  }
}


/**
 * Teks soal lengkap untuk ortu: stem + isi bentuk soal.
 * - BS: pernyataan bernomor (tanpa ini ortu hanya melihat instruksi «Tentukan B/S…»)
 * - PG / PGK: opsi berhuruf
 * - Jodoh: sisi kiri bernomor + daftar pilihan kanan
 * - Lain: stem saja
 *
 * ANTIREGRESI §Tka.AnalisisOrtu.TeksLengkap
 */
function teksSoalLengkapAnalisis(s: SoalKuis): string {
  const stem = teksPolos(s.teks).replace(/\s+/g, ' ').trim()
  const bagian: string[] = []
  if (stem) bagian.push(stem)

  if (s.tipe === 'bs' && Array.isArray(s.pernyataan) && s.pernyataan.length > 0) {
    s.pernyataan.forEach((p, i) => {
      const t = teksPolos(p.teks).replace(/\s+/g, ' ').trim()
      if (t) bagian.push(`(${i + 1}) ${t}`)
    })
  } else if ((s.tipe === 'pg' || s.tipe === 'pgk') && Array.isArray(s.opsi) && s.opsi.length > 0) {
    const H = 'ABCDEFGH'
    s.opsi.forEach((o, i) => {
      const t = teksPolos(o.teks).replace(/\s+/g, ' ').trim()
      if (t) bagian.push(`${H[i] ?? i + 1}. ${t}`)
    })
  } else if (s.tipe === 'jodoh' && Array.isArray(s.pasangan) && s.pasangan.length > 0) {
    s.pasangan.forEach((p, i) => {
      const k = teksPolos(p.kiri).replace(/\s+/g, ' ').trim()
      if (k) bagian.push(`(${i + 1}) ${k}`)
    })
    const kanan = s.pasangan
      .map((p) => teksPolos(p.kanan).replace(/\s+/g, ' ').trim())
      .filter(Boolean)
    if (kanan.length) bagian.push(`Pilihan: ${kanan.join(' · ')}`)
  }

  return bagian.join('\n')
}

/**
 * Bangun analisis satu mapel dari attempt + daftar soal kuis.
 * Async: resolve gambarId → data URL. Tidak menulis Firestore.
 */

/**
 * Materi dari paket sumber bila soal snapshot tidak menyimpan tipeMateri
 * (paket TKA sering mengunci materi di level paket — ANTIREGRESI §86).
 */

/** Label materi kanonis TKA (selaras MATERI_TKA / filter bank). */
const MATERI_TKA_KNOWN = [
  'Geometri dan Pengukuran', // sebelum 'Data' / potongan pendek
  'Pemahaman Tekstual',
  'Pemahaman Inferensial',
  'Evaluasi dan Apresiasi',
  'Pemahaman teks',
  'Bilangan',
  'Data',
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
] as const

/**
 * Ambil materi dari judul paket / sumberPaketJudul
 * (mis. «Bank Soal Paket 1 — Bilangan») bila field tipeMateri kosong.
 */
function materiDariJudulAtauTeks(teks?: string | null): string | undefined {
  if (!teks) return undefined
  const t = String(teks).replace(/\s+/g, ' ').trim()
  if (!t) return undefined
  const lower = t.toLowerCase()
  // Cocokkan label kanonis (case-insensitive); urutan array sudah prioritaskan frasa panjang.
  for (const m of MATERI_TKA_KNOWN) {
    if (lower.includes(m.toLowerCase())) return m
  }
  // Pola «… — Materi» / «… - Materi» / «… —Materi»
  const m = t.match(/\s*[—–\-]\s*([^—–\-]+)\s*$/)
  if (m?.[1]) {
    const cand = m[1].trim()
    const candLower = cand.toLowerCase()
    for (const k of MATERI_TKA_KNOWN) {
      if (candLower === k.toLowerCase() || candLower.includes(k.toLowerCase())) return k
    }
    if (cand.length >= 3 && cand.length <= 80) return cand
  }
  return undefined
}

async function petaMateriDariPaketSumber(
  soalList: SoalKuis[],
): Promise<Map<string, string>> {
  const ids = Array.from(
    new Set(
      soalList
        .map((s) => (s as { sumberPaketId?: string }).sumberPaketId)
        .filter((x): x is string => !!x && String(x).trim().length > 0)
        .map((x) => String(x)),
    ),
  )
  const peta = new Map<string, string>()
  if (!ids.length) return peta
  await Promise.all(
    ids.map(async (id) => {
      try {
        const p = await ambilPaket(id)
        if (!p) return
        const m =
          (p.tipeMateri && String(p.tipeMateri).trim()) ||
          materiDariJudulAtauTeks(p.judul) ||
          undefined
        if (m) peta.set(id, m)
      } catch {
        /* paket terhapus / rules — abaikan */
      }
    }),
  )
  return peta
}


/**
 * Lengkapi `tipeMateri` pada soal kuis dari paket / judul sumber.
 * Opsional simpan balik ke `lms_kuis` agar sebaran & analisis berikutnya stabil.
 * Return soal baru + jumlah yang dilengkapi.
 */
export async function lengkapiTipeMateriSoalList(
  soalList: SoalKuis[],
  opsi?: { simpanKeKuisId?: string },
): Promise<{ soal: SoalKuis[]; dilengkapi: number }> {
  if (!soalList.length) return { soal: soalList, dilengkapi: 0 }
  const materiPaket = await petaMateriDariPaketSumber(soalList)
  let dilengkapi = 0
  const soal = soalList.map((s) => {
    if (s.tipeMateri && String(s.tipeMateri).trim()) return s
    const sid = (s as { sumberPaketId?: string }).sumberPaketId
    const dariPaket = sid ? materiPaket.get(String(sid)) : undefined
    const dariJudul = materiDariJudulAtauTeks(
      (s as { sumberPaketJudul?: string }).sumberPaketJudul,
    )
    const m = dariPaket || dariJudul
    if (!m) return s
    dilengkapi += 1
    return { ...s, tipeMateri: m }
  })
  if (dilengkapi > 0 && opsi?.simpanKeKuisId) {
    try {
      await updateKuis(opsi.simpanKeKuisId, { soal })
    } catch (e) {
      console.warn('[analisis-materi] gagal simpan tipeMateri ke kuis', e)
    }
  }
  if (dilengkapi === 0) {
    const sampel = soalList.slice(0, 3).map((s) => ({
      id: s.id,
      tipeMateri: s.tipeMateri,
      sumberPaketId: (s as { sumberPaketId?: string }).sumberPaketId,
      sumberPaketJudul: (s as { sumberPaketJudul?: string }).sumberPaketJudul,
    }))
    console.warn('[analisis-materi] tidak ada materi terisi dari paket/judul', sampel)
  }
  return { soal, dilengkapi }
}

export async function bangunMapelAnalisisOrtu(input: {
  mapelOrtu: MapelOrtuTka
  jawaban: JawabanKuis
  soalList: SoalKuis[]
}): Promise<MapelAnalisisOrtu> {
  const { mapelOrtu, jawaban } = input
  // Lengkapi tipeMateri di memori (paket / judul sumber) sebelum bangun butir.
  const { soal: soalList } = await lengkapiTipeMateriSoalList(input.soalList)
  const detailById = new Map((jawaban.detail ?? []).map((d) => [d.soalId, d]))
  const jawabMap = jawaban.jawaban ?? {}
  const materiPaket = await petaMateriDariPaketSumber(soalList)

  const urutan = urutanCetakSoal(soalList)
  const soalOut: SoalAnalisisOrtu[] = []

  for (const { no, s } of urutan) {
    const d = detailById.get(s.id)
    const jawabRaw = jawabMap[s.id]
    const jawabAda =
      jawabRaw != null &&
      jawabRaw !== '' &&
      !(Array.isArray(jawabRaw) && jawabRaw.length === 0)
    const skorMaks = Number(s.poin) || 0
    const skor = Number(d?.skor) || 0
    const status = statusSoalDariDetail(d, skorMaks, jawabAda)

    const teksSoal = potongTeks(teksSoalLengkapAnalisis(s), BATAS_TEKS_SOAL)

    // Stimulus teks: sama pipeline kuis siswa (stimulusKeHtml → sanitasi).
    // Banyak butir TKA: tabel numerasi ada di gambarId, bukan di HTML stimulus.
    let stimulusHtml: string | undefined
    if (s.stimulus) {
      const sumber = stimulusKeHtml(s.stimulus)
      const a = bersihHtmlStimulusOrtu(sumber)
      const b = a || bersihHtmlStimulus(sumber)
      stimulusHtml = b || undefined
    }
    const stimulusRaw = s.stimulus ? teksPolosStimulus(s.stimulus) : ''
    const stimulus = stimulusRaw ? potongTeks(stimulusRaw, BATAS_STIMULUS) : undefined

    const jawabTeks = teksJawabanAnalisis(s, jawabRaw)
    const kunciTeks = teksKunciAnalisis(s) || '—'
    const pembahasanRaw = s.pembahasan ? teksPolos(s.pembahasan) : ''
    const pembahasan = pembahasanRaw ? potongTeks(pembahasanRaw, 800) : undefined

    const gambarIdSoal = (s as { gambarId?: string }).gambarId || undefined
    // Embed data URL untuk portal; pratinjau LMS mengandalkan gambarId → GambarSoal.
    let gambarDataUrl = await resolveGambarDataUrl(gambarIdSoal)
    if (!gambarDataUrl && s.stimulus) {
      const m = s.stimulus.match(
        /<img[^>]+src=["'](data:image\/[^"']+|https:\/\/[^"']+)["']/i,
      )
      if (m?.[1]?.startsWith('data:image/')) {
        gambarDataUrl = (await kompresDataUrlSnapshot(m[1])) || (
          m[1].length <= BATAS_GAMBAR_DATA_URL ? m[1] : undefined
        )
      } else if (m?.[1]?.startsWith('https://')) {
        gambarDataUrl = m[1]
      }
    }

    const dariSoal = s.tipeMateri ? String(s.tipeMateri).trim() : ''
    const sidPaket = (s as { sumberPaketId?: string }).sumberPaketId
    const dariPaket = sidPaket ? materiPaket.get(String(sidPaket)) : undefined
    const dariJudulSumber = materiDariJudulAtauTeks(
      (s as { sumberPaketJudul?: string }).sumberPaketJudul,
    )
    const tipeMateriOut = dariSoal || dariPaket || dariJudulSumber || undefined

    soalOut.push({
      no,
      soalId: s.id,
      tipe: s.tipe,
      teksSoal,
      ...(tipeMateriOut ? { tipeMateri: tipeMateriOut } : {}),
      ...((s as { sumberPaketJudul?: string }).sumberPaketJudul
        ? { sumberPaketJudul: String((s as { sumberPaketJudul?: string }).sumberPaketJudul) }
        : {}),
      ...(stimulus ? { stimulus } : {}),
      ...(stimulusHtml ? { stimulusHtml } : {}),
      ...(gambarIdSoal ? { gambarId: gambarIdSoal } : {}),
      ...(gambarDataUrl ? { gambarDataUrl } : {}),
      jawabTeks,
      kunciTeks,
      status,
      skor,
      skorMaks,
      ...(pembahasan ? { pembahasan } : {}),
    })
  }

  const skor = Number(jawaban.skorOtomatis) || 0
  const skorMaks = Number(jawaban.totalPoin) || 0
  const nilai100 = skorMaks > 0 ? skorKe100(skor, skorMaks) : null

  return {
    mapel: mapelOrtu,
    label: LABEL_MAPEL_ORTU[mapelOrtu],
    kuisId: jawaban.kuisId || undefined,
    judulKuis: jawaban.judulKuis || undefined,
    skor,
    skorMaks,
    nilai100,
    soal: soalOut,
  }
}

/**
 * Bangun dokumen lengkap di memori (pratinjau / sebelum simpan).
 * Async karena resolve gambar.
 */
export async function bangunDokAnalisisOrtu(input: {
  kelas: string
  tahap: TahapTryOutTka
  siswaId: string
  siswaNama: string
  mapelInput: Array<{
    mapelTka: MapelTkaNama
    jawaban: JawabanKuis
    soalList: SoalKuis[]
  }>
  status?: 'draf' | 'published'
  catatanGuru?: string
}): Promise<TkaAnalisisOrtuDok> {
  const kelas = String(input.kelas).toUpperCase()
  const id = idTkaAnalisisOrtu(kelas, input.tahap, input.siswaId)
  const mapel: Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>> = {}

  for (const m of input.mapelInput) {
    const kunci = MAPEL_TKA_KE_ORTU[m.mapelTka]
    if (!kunci) continue
    mapel[kunci] = await bangunMapelAnalisisOrtu({
      mapelOrtu: kunci,
      jawaban: m.jawaban,
      soalList: m.soalList,
    })
  }

  const status = input.status ?? 'draf'
  return {
    id,
    kelas,
    tahap: input.tahap,
    siswaId: input.siswaId,
    siswaNama: input.siswaNama,
    status,
    published: status === 'published',
    mapel,
    ...(input.catatanGuru ? { catatanGuru: input.catatanGuru } : {}),
  }
}

/** Baca satu dokumen analisis (guru / pratinjau published). */
export async function muatAnalisisOrtu(
  kelas: string,
  tahap: TahapTryOutTka,
  siswaId: string,
): Promise<TkaAnalisisOrtuDok | null> {
  const id = idTkaAnalisisOrtu(kelas, tahap, siswaId)
  const snap = await getDoc(doc(db, 'lms_tka_analisis_ortu', id))
  if (!snap.exists()) return null
  return dariDokAnalisis(snap.id, snap.data() as DocumentData)
}

/** Daftar analisis published satu kelas × tahap (untuk batch / portal cek). */
export async function daftarAnalisisOrtuKelas(
  kelas: string,
  tahap: TahapTryOutTka,
  opsi?: { hanyaPublished?: boolean },
): Promise<TkaAnalisisOrtuDok[]> {
  const kelasNorm = String(kelas).toUpperCase()
  const q = query(
    collection(db, 'lms_tka_analisis_ortu'),
    where('kelas', '==', kelasNorm),
    where('tahap', '==', tahap),
  )
  const snap = await getDocs(q)
  let list = snap.docs.map((d) => dariDokAnalisis(d.id, d.data() as DocumentData))
  if (opsi?.hanyaPublished) list = list.filter((x) => x.published)
  return list
}

function dariDokAnalisis(id: string, data: DocumentData): TkaAnalisisOrtuDok {
  return {
    id,
    kelas: String(data.kelas ?? ''),
    tahap: data.tahap as TahapTryOutTka,
    siswaId: String(data.siswaId ?? ''),
    siswaNama: String(data.siswaNama ?? ''),
    status: data.status === 'published' ? 'published' : 'draf',
    published: data.published === true || data.status === 'published',
    publishedAt: data.publishedAt,
    publishedBy: data.publishedBy,
    publishedByNama: data.publishedByNama,
    mapel: (data.mapel as TkaAnalisisOrtuDok['mapel']) || {},
    catatanGuru: data.catatanGuru ? String(data.catatanGuru) : undefined,
    updatedAt: data.updatedAt,
    createdAt: data.createdAt,
  }
}

/**
 * Simpan / merge dokumen analisis.
 * - Merge mapel: mapel baru menimpa kunci yang sama; mapel lain tetap.
 * - status published → published=true + publishedAt.
 * - status draf → published=false (tarik dari portal).
 */
export async function simpanAnalisisOrtu(
  dok: TkaAnalisisOrtuDok,
  opsi: { status: 'draf' | 'published' },
): Promise<TkaAnalisisOrtuDok> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Belum login.')
  const id = dok.id || idTkaAnalisisOrtu(dok.kelas, dok.tahap, dok.siswaId)
  const ref = doc(db, 'lms_tka_analisis_ortu', id)
  const existing = await getDoc(ref)
  const prev = existing.exists() ? (existing.data() as DocumentData) : null

  const mapelGabung: Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>> = {
    ...((prev?.mapel as Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>>) || {}),
    ...(dok.mapel || {}),
  }

  const status = opsi.status
  const published = status === 'published'
  const payload: Record<string, unknown> = {
    kelas: String(dok.kelas).toUpperCase(),
    tahap: dok.tahap,
    siswaId: dok.siswaId,
    siswaNama: dok.siswaNama,
    status,
    published,
    mapel: mapelGabung,
    updatedAt: serverTimestamp(),
    updatedBy: uid,
  }
  if (dok.catatanGuru) payload.catatanGuru = dok.catatanGuru
  if (!existing.exists()) payload.createdAt = serverTimestamp()

  if (published) {
    payload.publishedAt = serverTimestamp()
    payload.publishedBy = uid
    payload.publishedByNama = dok.publishedByNama || auth.currentUser?.displayName || ''
  } else {
    // Tarik: tetap simpan draf, hilangkan flag published
    payload.published = false
  }

  await setDoc(ref, payload, { merge: true })
  return {
    ...dok,
    id,
    status,
    published,
    mapel: mapelGabung,
  }
}

/** Tarik dari portal (status → draf, published false). Mapel tetap. */
export async function tarikAnalisisOrtu(
  kelas: string,
  tahap: TahapTryOutTka,
  siswaId: string,
): Promise<void> {
  const id = idTkaAnalisisOrtu(kelas, tahap, siswaId)
  const ref = doc(db, 'lms_tka_analisis_ortu', id)
  const snap = await getDoc(ref)
  if (!snap.exists()) return
  await setDoc(
    ref,
    {
      status: 'draf',
      published: false,
      updatedAt: serverTimestamp(),
      updatedBy: auth.currentUser?.uid || null,
    },
    { merge: true },
  )
}

export function mapelTkaKeOrtu(mapel: MapelTkaNama): MapelOrtuTka | null {
  return MAPEL_TKA_KE_ORTU[mapel] ?? null
}
