/**
 * Jumlah SISWA yang sudah DINILAI pada suatu tugas (angka «Dinilai» di kartu dashboard).
 * ANTIREGRESI §Tugas.Dinilai.
 *
 * - Sumber = dokumen `lms_nilai_tugas` (satu dokumen per siswa per tugas), BUKAN pengumpulan:
 *   banyak guru menilai langsung di kelas tanpa siswa/guru mengunggah bukti, sehingga
 *   «Terkumpul» bisa 0 padahal «Dinilai» sudah penuh. Keduanya angka yang berdiri sendiri.
 * - Hitung dengan agregat `count` (murah) per kombinasi kelas × mapel tugas. Tugas proyek lintas
 *   mapel dapat menyimpan nilai di mapel utama ATAU mapel lain → semua `semuaMapelTugas` dihitung.
 *   Query WAJIB memuat tugasId + kelas + mapel (pola yang sama dengan `daftarNilaiTugas`).
 * - Kombinasi yang ditolak rules dilewati (warn); bila SEMUA gagal → lempar galat (UI tampil «—»).
 * - Cache sesi singkat; `hapusCacheDinilai` dipanggil setiap nilai disimpan/dihapus agar angka
 *   dashboard langsung benar saat guru kembali dari halaman nilai.
 */
import { collection, getCountFromServer, query, where } from 'firebase/firestore'
import { db } from './firebase'
import { semuaMapelTugas, type TugasLms } from '../types/tugas'

const kelasSemua = (t: TugasLms) => [...new Set([t.kelas, ...(t.kelasList ?? [])].filter(Boolean))]

export async function hitungDinilaiTugas(tugas: TugasLms): Promise<number> {
  const kelas = kelasSemua(tugas).map((k) => String(k).toUpperCase())
  const mapel = semuaMapelTugas(tugas)
  let total = 0
  let berhasil = 0
  let galat: unknown = null
  for (const k of kelas) {
    for (const m of mapel) {
      try {
        const snap = await getCountFromServer(
          query(
            collection(db, 'lms_nilai_tugas'),
            where('tugasId', '==', tugas.id),
            where('kelas', '==', k),
            where('mapel', '==', m),
          ),
        )
        total += snap.data().count
        berhasil += 1
      } catch (e) {
        galat = e
        console.warn('hitungDinilaiTugas:', k, m, e)
      }
    }
  }
  if (berhasil === 0 && galat) throw galat
  return total
}

const CACHE_MS = 90_000
const cache = new Map<string, { n: number; t: number }>()

export async function hitungDinilaiTugasCache(tugas: TugasLms, paksa = false): Promise<number> {
  const c = cache.get(tugas.id)
  if (!paksa && c && Date.now() - c.t < CACHE_MS) return c.n
  const n = await hitungDinilaiTugas(tugas)
  cache.set(tugas.id, { n, t: Date.now() })
  return n
}

export function dinilaiDiCache(tugasId: string): number | undefined {
  return cache.get(tugasId)?.n
}

/** Buang cache satu tugas (panggil setelah nilai disimpan/dihapus). */
export function hapusCacheDinilai(tugasId: string): void {
  cache.delete(tugasId)
}
