/**
 * Baca periode akademik aktif dari sumber Penilaian (shared Firebase).
 * Koleksi: periode_akademik, config/akademik.
 * Tidak menulis periode master (itu domain admin Penilaian).
 *
 * LMS hanya: baca aktif, tulis field tahunAjaran+semester ke lms_kuis / lms_tugas,
 * migrasi data lama, filter daftar.
 */
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  updateDoc,
  writeBatch,
  limit,
  where,
  type QueryDocumentSnapshot,
} from 'firebase/firestore'
import { db, isFirebaseConfigured } from './firebase'
import type { PeriodeAkademik, PeriodeAktif, Semester } from '../types/periodeAkademik'
import {
  buatIdPeriode,
  labelPeriode,
  periodeDariTanggal,
  PERIODE_DEFAULT_SEKOLAH,
  semesterValid,
} from '../types/periodeAkademik'

const KOLEKSI_PERIODE = 'periode_akademik'

let cachePeriode: { at: number; value: PeriodeAktif } | null = null
const CACHE_MS = 60_000

function kePeriode(id: string, data: Record<string, unknown>): PeriodeAkademik {
  return {
    id,
    tahunAjaran: String(data.tahunAjaran ?? ''),
    semester: data.semester === '2' ? '2' : '1',
    aktif: data.aktif !== false,
    label: typeof data.label === 'string' ? data.label : undefined,
    isDefault: data.isDefault === true,
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
  }
}

/**
 * Periode default sekolah (isDefault di periode_akademik, fallback config/akademik, fallback kalender).
 * Cache 60 detik di memori klien.
 */
export async function ambilPeriodeAktif(force = false): Promise<PeriodeAktif> {
  if (!force && cachePeriode && Date.now() - cachePeriode.at < CACHE_MS) {
    return cachePeriode.value
  }

  if (!isFirebaseConfigured) {
    const v = PERIODE_DEFAULT_SEKOLAH
    cachePeriode = { at: Date.now(), value: v }
    return v
  }

  try {
    // 1) periode_akademik isDefault (full list bila auth; fallback aktif-only di login)
    let list: PeriodeAkademik[] = []
    try {
      const snap = await getDocs(collection(db, KOLEKSI_PERIODE))
      list = snap.docs.map((d) => kePeriode(d.id, d.data() as Record<string, unknown>))
    } catch {
      list = await daftarPeriodeAktif()
    }
    const def = list.find((p) => p.isDefault && p.tahunAjaran)
    if (def) {
      const v: PeriodeAktif = {
        tahunAjaran: def.tahunAjaran,
        semester: def.semester,
        label: labelPeriode(def),
        sumber: 'periode_akademik',
      }
      cachePeriode = { at: Date.now(), value: v }
      return v
    }

    // 2) config/akademik (legacy)
    const cfg = await getDoc(doc(db, 'config', 'akademik'))
    if (cfg.exists()) {
      const d = cfg.data()
      const ta = String(d.tahunAjaran ?? d.tahunAjaranAktif ?? '').trim()
      const sem = semesterValid(d.semesterAktif ?? d.semester)
      if (ta && sem) {
        const v: PeriodeAktif = {
          tahunAjaran: ta,
          semester: sem,
          label: labelPeriode({ tahunAjaran: ta, semester: sem }),
          sumber: 'config',
        }
        cachePeriode = { at: Date.now(), value: v }
        return v
      }
    }
  } catch (e) {
    console.warn('[periodeAkademik] gagal baca Firestore, pakai kalender/default', e)
  }

  // 3) Kalender; jika hasil aneh vs default sekolah, tetap prefer default sekolah saat ini
  const kal = periodeDariTanggal()
  // Des 2026 → kalender = ganjil 2026/2027, tetapi sekolah sudah di genap 2026/2027
  // menurut user → jika kalender beda dari PERIODE_DEFAULT_SEKOLAH, tetap pakai default sekolah
  // hanya bila tahun ajaran sama (tahun berjalan).
  const v =
    kal.tahunAjaran === PERIODE_DEFAULT_SEKOLAH.tahunAjaran
      ? PERIODE_DEFAULT_SEKOLAH
      : kal
  cachePeriode = { at: Date.now(), value: v }
  return v
}

export function invalidateCachePeriode(): void {
  cachePeriode = null
}

function urutPeriode(list: PeriodeAkademik[]): PeriodeAkademik[] {
  return [...list].sort((a, b) => {
    if (a.tahunAjaran !== b.tahunAjaran) return b.tahunAjaran.localeCompare(a.tahunAjaran)
    return Number(b.semester) - Number(a.semester)
  })
}

/**
 * Periode aktif saja — boleh dibaca **tanpa login** (rules: resource.data.aktif == true).
 * Wajib pakai where aktif==true agar query lolos di halaman login (ANTIREGRESI §Periode.LoginPilih).
 * Pola sama listPeriodeAktif di SDM01Penilaian.
 */
export async function daftarPeriodeAktif(): Promise<PeriodeAkademik[]> {
  if (!isFirebaseConfigured) return []
  try {
    const snap = await getDocs(
      query(collection(db, KOLEKSI_PERIODE), where('aktif', '==', true)),
    )
    return urutPeriode(
      snap.docs.map((d) => kePeriode(d.id, d.data() as Record<string, unknown>)),
    )
  } catch (e) {
    console.warn('[periodeAkademik] daftarPeriodeAktif', e)
    return []
  }
}

/**
 * Daftar periode untuk dropdown.
 * 1) Coba seluruh koleksi (setelah login: isGuru() mengizinkan).
 * 2) Fallback query aktif==true (halaman login / permission terbatas).
 */
export async function daftarPeriodeAkademik(): Promise<PeriodeAkademik[]> {
  if (!isFirebaseConfigured) return []
  try {
    const snap = await getDocs(collection(db, KOLEKSI_PERIODE))
    return urutPeriode(
      snap.docs.map((d) => kePeriode(d.id, d.data() as Record<string, unknown>)),
    )
  } catch (e) {
    console.warn('[periodeAkademik] daftarPeriode (full) → fallback aktif', e)
    return daftarPeriodeAktif()
  }
}

/** Infer semester dari tanggal (createdAt / waktuMulai). */
export function inferPeriodeDariWaktu(waktu: unknown): { tahunAjaran: string; semester: Semester } {
  let d: Date
  if (waktu && typeof waktu === 'object' && 'seconds' in (waktu as object)) {
    d = new Date((waktu as { seconds: number }).seconds * 1000)
  } else if (typeof waktu === 'string' || typeof waktu === 'number') {
    d = new Date(waktu)
  } else if (waktu instanceof Date) {
    d = waktu
  } else {
    d = new Date()
  }
  if (Number.isNaN(d.getTime())) d = new Date()
  const p = periodeDariTanggal(d)
  return { tahunAjaran: p.tahunAjaran, semester: p.semester }
}

export type HasilMigrasiPeriode = {
  koleksi: 'lms_kuis' | 'lms_tugas'
  diproses: number
  diisi: number
  dilewati: number
  error: string[]
}

/**
 * Migrasi hati-hati: isi tahunAjaran + semester hanya pada dokumen yang **belum punya keduanya**.
 * Sumber inferensi (urutan):
 *  1. waktuMulai (kuis) / tenggat (tugas) bila valid
 *  2. createdAt
 *  3. periode aktif sekolah (fallback)
 *
 * Tidak mengubah dokumen yang sudah punya field. Batch max 400 per putaran.
 * Hanya admin yang boleh memanggil (UI + rules update kuis/tugas lewat lmsTulisMapelKelas —
 * admin biasanya punya akses luas; migrasi massal disarankan lewat akun admin).
 */
export async function migrasiPeriodeKoleksi(
  koleksiNama: 'lms_kuis' | 'lms_tugas',
  opsi?: { dryRun?: boolean; batas?: number },
): Promise<HasilMigrasiPeriode> {
  const hasil: HasilMigrasiPeriode = {
    koleksi: koleksiNama,
    diproses: 0,
    diisi: 0,
    dilewati: 0,
    error: [],
  }
  if (!isFirebaseConfigured) {
    hasil.error.push('Firebase belum dikonfigurasi')
    return hasil
  }

  const aktif = await ambilPeriodeAktif()
  const batas = opsi?.batas ?? 500
  const dry = opsi?.dryRun === true

  const snap = await getDocs(query(collection(db, koleksiNama), limit(batas)))
  const perlu: { ref: QueryDocumentSnapshot; tahunAjaran: string; semester: Semester }[] = []

  for (const d of snap.docs) {
    hasil.diproses++
    const data = d.data() as Record<string, unknown>
    const adaTa = typeof data.tahunAjaran === 'string' && data.tahunAjaran.trim().length > 0
    const adaSem = semesterValid(data.semester)
    if (adaTa && adaSem) {
      hasil.dilewati++
      continue
    }

    let infer: { tahunAjaran: string; semester: Semester }
    const waktuKuis = data.waktuMulai
    const waktuTugas = data.tenggat
    const created = data.createdAt
    if (koleksiNama === 'lms_kuis' && waktuKuis) {
      infer = inferPeriodeDariWaktu(waktuKuis)
    } else if (koleksiNama === 'lms_tugas' && waktuTugas) {
      infer = inferPeriodeDariWaktu(waktuTugas)
    } else if (created) {
      infer = inferPeriodeDariWaktu(created)
    } else {
      infer = { tahunAjaran: aktif.tahunAjaran, semester: aktif.semester }
    }

    // Jangan timpa field yang sudah ada sebagian
    const tahunAjaran = adaTa ? String(data.tahunAjaran) : infer.tahunAjaran
    const semester = adaSem ?? infer.semester
    perlu.push({ ref: d, tahunAjaran, semester })
  }

  if (dry) {
    hasil.diisi = perlu.length
    return hasil
  }

  // Batch 400
  for (let i = 0; i < perlu.length; i += 400) {
    const chunk = perlu.slice(i, i + 400)
    const batch = writeBatch(db)
    for (const item of chunk) {
      batch.update(item.ref.ref, {
        tahunAjaran: item.tahunAjaran,
        semester: item.semester,
      })
    }
    try {
      await batch.commit()
      hasil.diisi += chunk.length
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      hasil.error.push(`batch ${i}: ${msg}`)
      // fallback per-doc
      for (const item of chunk) {
        try {
          await updateDoc(item.ref.ref, {
            tahunAjaran: item.tahunAjaran,
            semester: item.semester,
          })
          hasil.diisi++
        } catch (e2) {
          hasil.error.push(`${item.ref.id}: ${e2 instanceof Error ? e2.message : String(e2)}`)
        }
      }
    }
  }

  return hasil
}

export async function migrasiPeriodeSemua(opsi?: {
  dryRun?: boolean
}): Promise<{ kuis: HasilMigrasiPeriode; tugas: HasilMigrasiPeriode }> {
  const kuis = await migrasiPeriodeKoleksi('lms_kuis', opsi)
  const tugas = await migrasiPeriodeKoleksi('lms_tugas', opsi)
  return { kuis, tugas }
}

/**
 * Payload default untuk create kuis/tugas.
 * Mengutamakan periode kerja sesi (pilihan login / localStorage),
 * fallback ke default sekolah (isDefault).
 */
export async function bidangPeriodeDefault(): Promise<{
  tahunAjaran: string
  semester: Semester
}> {
  const { ambilPeriodeKerja } = await import('./periodeKerja')
  const p = await ambilPeriodeKerja()
  return { tahunAjaran: p.tahunAjaran, semester: p.semester }
}

export { buatIdPeriode, labelPeriode, semesterValid }
