/** Tipe soal yang boleh dipilih di latihan mandiri (hanya yang dinilai otomatis). */
export type TipeLatihanMandiri = 'pg' | 'pgk' | 'bs' | 'jodoh'

export const TIPE_LATIHAN_MANDIRI: readonly TipeLatihanMandiri[] = ['pg', 'pgk', 'bs', 'jodoh']

export const NAMA_TIPE_LATIHAN: Record<TipeLatihanMandiri, string> = {
  pg: 'Pilihan ganda',
  pgk: 'Pilihan ganda kompleks',
  bs: 'Benar / Salah',
  jodoh: 'Menjodohkan',
}

export const JUMLAH_LATIHAN_MANDIRI = [15, 20, 25] as const
export type JumlahLatihanMandiri = (typeof JUMLAH_LATIHAN_MANDIRI)[number]

/** Meta paket bank yang aman dikirim ke klien (tanpa soal/kunci). */
export interface PaketLatihanMeta {
  id: string
  judul: string
  mapel: string
  deskripsi?: string
  jumlahSoal: number
  /** Jumlah soal auto-grade per tipe di paket. */
  jumlahPerTipe: Partial<Record<TipeLatihanMandiri, number>>
  /** Total soal tipe yang diizinkan latihan mandiri. */
  totalAuto: number
}

/** Respons generate: soal sudah tanpa kunci & tanpa pembahasan. */
export interface SesiLatihanGenerate {
  sesiId: string
  mapel: string
  paketJudul: string
  jumlah: number
  totalPoin: number
  /** Soal siap ditampilkan (tipe Soal tanpa kunci). */
  soal: unknown[]
}

/** Hasil setelah submit — hanya skor total (tidak ada detail per soal). */
export interface HasilLatihanMandiri {
  hasilId: string
  skorOtomatis: number
  totalPoin: number
  /** Skala 0–100, satu desimal. */
  persen: number
  benar: number
  salah: number
  jumlahSoal: number
  mapel: string
  paketJudul: string
}
