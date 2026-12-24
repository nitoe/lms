/**
 * Bangun & kelola snapshot analisis hasil TKA untuk portal orang tua.
 *
 * - Pratinjau: bangun di memori (tanpa tulis Firestore).
 * - Draf / published: tulis ke lms_tka_analisis_ortu.
 * - Mapel digabung (publish BI tidak menghapus MTK yang sudah ada).
 *
 * ANTIREGRESI §Tka.AnalisisOrtu — snapshot stabil; nomor soal = urutanCetakSoal.
 */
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
import { teksPolos } from './html'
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

const BATAS_TEKS_SOAL = 480
const BATAS_STIMULUS = 1600

function potongTeks(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.45 ? slice.slice(0, sp) : slice) + '…'
}

/**
 * Tentukan status butir dari detail jawaban + skor.
 * Pola selaras exportAnalisisKuis (StatusHasilSoal) tapi enum ringkas untuk ortu.
 */
export function statusSoalDariDetail(
  detail: { benar?: boolean; skor?: number; butuhManual?: boolean; dinilaiManual?: boolean } | undefined,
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
 * Bangun analisis satu mapel dari attempt + daftar soal kuis.
 * Tidak menulis Firestore — aman untuk pratinjau.
 */
export function bangunMapelAnalisisOrtu(input: {
  mapelOrtu: MapelOrtuTka
  jawaban: JawabanKuis
  soalList: SoalKuis[]
}): MapelAnalisisOrtu {
  const { mapelOrtu, jawaban, soalList } = input
  const detailById = new Map(
    (jawaban.detail ?? []).map((d) => [d.soalId, d]),
  )
  const jawabMap = jawaban.jawaban ?? {}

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

    const teksSoal = potongTeks(teksPolos(s.teks), BATAS_TEKS_SOAL)
    const stimulusRaw = s.stimulus ? teksPolos(s.stimulus) : ''
    const stimulus = stimulusRaw ? potongTeks(stimulusRaw, BATAS_STIMULUS) : undefined
    const jawabTeks = teksJawabanAnalisis(s, jawabRaw)
    const kunciTeks = teksKunciAnalisis(s) || '—'
    const pembahasanRaw = s.pembahasan ? teksPolos(s.pembahasan) : ''
    const pembahasan = pembahasanRaw ? potongTeks(pembahasanRaw, 800) : undefined

    soalOut.push({
      no,
      soalId: s.id,
      tipe: s.tipe,
      teksSoal,
      ...(stimulus ? { stimulus } : {}),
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
 * `mapelInput` = daftar mapel yang sudah punya jawaban + soal.
 */
export function bangunDokAnalisisOrtu(input: {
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
}): TkaAnalisisOrtuDok {
  const kelas = String(input.kelas).toUpperCase()
  const id = idTkaAnalisisOrtu(kelas, input.tahap, input.siswaId)
  const mapel: Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>> = {}

  for (const m of input.mapelInput) {
    const kunci = MAPEL_TKA_KE_ORTU[m.mapelTka]
    if (!kunci) continue
    mapel[kunci] = bangunMapelAnalisisOrtu({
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
  if (opsi?.hanyaPublished) {
    list = list.filter((x) => x.published)
  }
  list.sort((a, b) => (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id'))
  return list
}

/**
 * Simpan draf atau publish satu siswa.
 * Mapel digabung dengan dokumen yang sudah ada agar publish satu mapel
 * tidak menghapus mapel lain (ANTIREGRESI §Tka.AnalisisOrtu.MergeMapel).
 */
export async function simpanAnalisisOrtu(
  dok: TkaAnalisisOrtuDok,
  opsi: { status: 'draf' | 'published' },
): Promise<TkaAnalisisOrtuDok> {
  const user = auth.currentUser
  const status = opsi.status
  const published = status === 'published'
  const ref = doc(db, 'lms_tka_analisis_ortu', dok.id)

  // Gabung mapel dengan yang sudah tersimpan
  const existing = await getDoc(ref)
  const mapelGabung: Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>> = {
    ...((existing.exists()
      ? (existing.data() as DocumentData).mapel
      : {}) as Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>>),
    ...dok.mapel,
  }

  const payload: Record<string, unknown> = {
    id: dok.id,
    kelas: String(dok.kelas).toUpperCase(),
    tahap: dok.tahap,
    siswaId: dok.siswaId,
    siswaNama: dok.siswaNama,
    status,
    published,
    mapel: mapelGabung,
    updatedAt: serverTimestamp(),
  }
  if (dok.catatanGuru) payload.catatanGuru = dok.catatanGuru
  if (published) {
    payload.publishedAt = serverTimestamp()
    if (user) {
      payload.publishedBy = user.uid
      payload.publishedByNama = user.displayName || user.email || ''
    }
  } else {
    // Draf: jangan biarkan publishedAt menipu — status draf = belum portal
    payload.published = false
  }

  await setDoc(ref, payload, { merge: true })

  return {
    ...dok,
    status,
    published,
    mapel: mapelGabung,
  }
}

/**
 * Tarik dari portal: status kembali draf, published=false.
 * Data mapel tetap (bisa dipublish ulang tanpa bangun ulang).
 */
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
    },
    { merge: true },
  )
}

function dariDokAnalisis(id: string, data: DocumentData): TkaAnalisisOrtuDok {
  const status = data.status === 'published' ? 'published' : 'draf'
  return {
    id,
    kelas: String(data.kelas ?? ''),
    tahap: data.tahap as TahapTryOutTka,
    siswaId: String(data.siswaId ?? ''),
    siswaNama: String(data.siswaNama ?? ''),
    status,
    published: data.published === true || status === 'published',
    publishedAt: data.publishedAt,
    publishedBy: typeof data.publishedBy === 'string' ? data.publishedBy : undefined,
    publishedByNama:
      typeof data.publishedByNama === 'string' ? data.publishedByNama : undefined,
    mapel: (data.mapel as TkaAnalisisOrtuDok['mapel']) ?? {},
    catatanGuru: typeof data.catatanGuru === 'string' ? data.catatanGuru : undefined,
    updatedAt: data.updatedAt,
  }
}

/** Mapel TKA → kunci ortu (BI/MTK/IPA). */
export function mapelTkaKeOrtu(mapel: string): MapelOrtuTka | null {
  if (mapel in MAPEL_TKA_KE_ORTU) return MAPEL_TKA_KE_ORTU[mapel as MapelTkaNama]
  return null
}
