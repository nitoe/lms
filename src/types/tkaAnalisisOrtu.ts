/**
 * Snapshot analisis hasil TKA per siswa untuk portal orang tua.
 * Independen dari lms_tka_hasil_ortu (skor/ranking/sebaran).
 *
 * Koleksi: lms_tka_analisis_ortu/{KELAS}_{tahap}_{siswaId}
 * Contoh id: 6A_III_abc123siswa
 */
import type { TahapTryOutTka } from './kuis'
import type { MapelOrtuTka } from './tkaPublikasi'

/** Status publish dokumen analisis. */
export type StatusAnalisisOrtu = 'draf' | 'published'

/**
 * Status satu butir soal di snapshot ortu.
 * - benar / salah / sebagian: dari penskoran otomatis
 * - kosong: siswa tidak menjawab
 * - manual: uraian / isian yang masih butuh atau sudah dinilai manual
 */
export type StatusSoalAnalisisOrtu =
  | 'benar'
  | 'salah'
  | 'sebagian'
  | 'kosong'
  | 'manual'

/** Satu butir soal dalam analisis ortu (teks sudah polos, siap tampil). */
export type SoalAnalisisOrtu = {
  no: number
  soalId: string
  tipe: string
  /** Teks soal polos (dipotong bila sangat panjang). */
  teksSoal: string
  /**
   * Materi / elemen / dimensi TKA (dari `tipeMateri` di bank/kuis).
   * Contoh MTK: Bilangan, Geometri dan Pengukuran, Data.
   * Contoh BI: Pemahaman Tekstual, Pemahaman Inferensial, Evaluasi dan Apresiasi.
   * Opsional — snapshot lama tanpa field ini digroup sebagai «Lainnya».
   */
  tipeMateri?: string
  /** Judul paket bank sumber (untuk fallback group materi di portal). */
  sumberPaketJudul?: string
  /**
   * Stimulus / bacaan soal (teks polos ringkas), bila ada.
   * Untuk pencarian / fallback; tampilan utama pakai stimulusHtml.
   */
  stimulus?: string
  /**
   * Stimulus HTML aman (tabel, paragraf). Dari bersihHtmlStimulus / ortu.
   * Portal & pratinjau merender ini agar tabel numerasi tampil utuh.
   */
  stimulusHtml?: string
  /**
   * ID `lms_gambar` (gambar bacaan / ilustrasi soal).
   * Pratinjau LMS: render lewat GambarSoal (live), sama seperti kuis siswa.
   * Banyak soal TKA menyimpan tabel numerasi sebagai gambar, bukan HTML.
   */
  gambarId?: string
  /**
   * Data URL gambar terkompres (dari gambarId).
   * Wajib untuk portal (rules lms_gambar tidak terbuka ke ortu).
   * Pratinjau LMS: cadangan bila GambarSoal gagal.
   */
  gambarDataUrl?: string
  /** Jawaban siswa dalam bentuk teks terbaca. */
  jawabTeks: string
  /** Kunci jawaban dalam bentuk teks terbaca. */
  kunciTeks: string
  status: StatusSoalAnalisisOrtu
  skor: number
  skorMaks: number
  /**
   * Pembahasan dari bank soal (field `pembahasan`), sudah di-teks-polos.
   * Kosong bila bank tidak mengisi.
   */
  pembahasan?: string
}

/** Analisis satu mapel untuk satu siswa × tahap. */
export type MapelAnalisisOrtu = {
  mapel: MapelOrtuTka
  label: string
  /** Id kuis sumber (untuk jejak). */
  kuisId?: string
  judulKuis?: string
  skor: number
  skorMaks: number
  /** 0–100, null bila skorMaks 0. */
  nilai100: number | null
  soal: SoalAnalisisOrtu[]
}

/**
 * Dokumen `lms_tka_analisis_ortu/{kelas}_{tahap}_{siswaId}`.
 * Satu dokumen per siswa × tahap; berisi semua mapel yang dipublish.
 */
export type TkaAnalisisOrtuDok = {
  id: string
  kelas: string
  tahap: TahapTryOutTka
  siswaId: string
  siswaNama: string
  status: StatusAnalisisOrtu
  /** true hanya jika status === 'published'. Portal hanya baca published. */
  published: boolean
  publishedAt?: unknown
  publishedBy?: string
  publishedByNama?: string
  /** Per mapel yang ikut tahap (BI/MTK; +IPA hanya tahap II historis). */
  mapel: Partial<Record<MapelOrtuTka, MapelAnalisisOrtu>>
  catatanGuru?: string
  updatedAt?: unknown
  createdAt?: unknown
}

/** ID dokumen analisis ortu. */
export function idTkaAnalisisOrtu(
  kelas: string,
  tahap: TahapTryOutTka,
  siswaId: string,
): string {
  return `${String(kelas).toUpperCase()}_${tahap}_${siswaId}`
}

export const LABEL_STATUS_SOAL_ORTU: Record<StatusSoalAnalisisOrtu, string> = {
  benar: 'Benar',
  salah: 'Salah',
  sebagian: 'Sebagian',
  kosong: 'Tidak dijawab',
  manual: 'Dinilai manual',
}
