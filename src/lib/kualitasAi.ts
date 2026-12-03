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

/** Taksiran biaya satu analisis dari server (bukan tagihan resmi). */
export type BiayaAi = { usd: number; rp: number; masuk: number; keluar: number }

export function teksBiaya(b?: BiayaAi | null): string {
  if (!b || !Number.isFinite(b.rp)) return ''
  return `≈ Rp ${b.rp.toLocaleString('id-ID')}`
}
