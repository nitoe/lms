/**
 * Tingkat mutu analisis AI yang dipilih guru (disimpan di peramban). Dikirim ke Cloud Function sebagai
 * `kualitas`; server memilih model + tingkat penalaran (lihat `KUALITAS` di nilaiTugasLmsAi.js) dan
 * menaksir biaya. Bila tidak dikirim, server memakai «seimbang». ANTIREGRESI §AI.Biaya.
 */
export type KualitasAi = 'hemat' | 'seimbang' | 'akurat'

export const DAFTAR_KUALITAS: { id: KualitasAi; label: string; ket: string }[] = [
  { id: 'hemat', label: 'Hemat', ket: 'Paling murah (± 1/10 biaya Akurat). Cukup untuk isian/uraian pendek dan tugas sederhana.' },
  { id: 'seimbang', label: 'Seimbang', ket: 'Disarankan (± 1/5 biaya Akurat). Penalaran sedang, teliti untuk kebanyakan tugas.' },
  { id: 'akurat', label: 'Akurat', ket: 'Paling teliti dan paling mahal. Pakai untuk tugas penting, video panjang, atau memeriksa ulang.' },
]

const KUNCI = 'lms_kualitas_ai'

export function bacaKualitasAi(): KualitasAi {
  try {
    const v = localStorage.getItem(KUNCI)
    return v === 'hemat' || v === 'akurat' || v === 'seimbang' ? v : 'seimbang'
  } catch {
    return 'seimbang'
  }
}

export function simpanKualitasAi(k: KualitasAi): void {
  try {
    localStorage.setItem(KUNCI, k)
  } catch {
    /* peramban memblokir penyimpanan: pilihan berlaku sampai halaman dimuat ulang */
  }
}

/**
 * Cek ganda untuk kuis isian/uraian: server memakai 2 penilai AI; penilai ke-3 HANYA untuk butir yang hasil
 * keduanya berbeda, lalu mengambil status poin yang disepakati (lebih konsisten, biaya ± 2,3×). Default AKTIF. ANTIREGRESI §Kuis.AiNilai.v3.
 */
const KUNCI_KONSENSUS = 'lms_konsensus_ai'

export function bacaKonsensusAi(): 1 | 3 {
  try {
    return localStorage.getItem(KUNCI_KONSENSUS) === '1' ? 1 : 3
  } catch {
    return 3
  }
}

export function simpanKonsensusAi(n: 1 | 3): void {
  try {
    localStorage.setItem(KUNCI_KONSENSUS, String(n))
  } catch {
    /* berlaku sampai halaman dimuat ulang */
  }
}

/** Taksiran biaya satu analisis dari server (bukan tagihan resmi). */
export type BiayaAi = { usd: number; rp: number; masuk: number; keluar: number }

export function teksBiaya(b?: BiayaAi | null): string {
  if (!b || !Number.isFinite(b.rp)) return ''
  return `≈ Rp ${b.rp.toLocaleString('id-ID')}`
}
