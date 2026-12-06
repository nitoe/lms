/**
 * Klien Cloud Function `nilaiTugasLmsAi` (repo SDM01Penilaian): USULAN nilai tugas dari
 * bukti foto/video siswa + rubrik. ANTIREGRESI §Tugas.NilaiAi.
 *
 * - Hanya akun AI (UID + email, `bolehAiTugas`); server memeriksa ulang.
 * - Hanya mengirim `tugasId` + `siswaId`; rubrik & bukti dibaca server dari Firestore/Storage.
 * - Hasil BUKAN nilai: guru menerapkan ke draf, memeriksa, lalu menyimpan lewat alur biasa.
 */
import { getFunctions, httpsCallable } from 'firebase/functions'
import { bacaKonsensusAi, bacaKualitasAi, type BiayaAi } from './kualitasAi'
import { app, auth } from './firebase'
import { bolehAiTugas } from './penilaianTugas'

const REGION = 'asia-southeast2'
/**
 * Analisis memakai model penalaran tinggi + bukti foto/video, bisa 1–4 menit; default SDK hanya 70 dtk.
 * Server membatasi 540 dtk (`timeoutSeconds`); klien menunggu sedikit di bawahnya. ANTIREGRESI §Tugas.NilaiAi.v2.
 */
const TIMEOUT_MS = 535_000

export type KeyakinanAi = 'tinggi' | 'sedang' | 'rendah'

/** Status pemeriksaan satu butir persyaratan pada bukti (diperiksa AI butir demi butir). */
export type StatusButirAi = 'terpenuhi' | 'sebagian' | 'tidak_terlihat' | 'tidak_ada'

export type ButirAi = {
  butir: string
  wajib: boolean
  status: StatusButirAi
  temuan: string
  /** Hanya pada kelengkapan global: nomor bukti yang dirujuk. */
  bukti?: number[]
  /** v3: «2/2» = 2 dari 2 penilai AI memberi status yang sama dengan hasil akhir. */
  sepakat?: string
}

/**
 * v3 (ANTIREGRESI §Tugas.NilaiAi.v3): keterangan konsistensi penilaian bukti (hasil tersimpan, cek ganda, model).
 * Semua field OPSIONAL pada respons: function lama yang belum di-deploy tidak mengirimnya.
 */
export type KonsistensiTugasAi = {
  versi: string
  konsensus: 1 | 3
  /** true bila pemeriksaan bukti berasal dari hasil tersimpan (penilai AI tidak dipanggil). */
  dariCache: boolean
  narasiDariCache?: boolean
  /** true bila umpan balik memakai versi sederhana karena penulis AI gagal (skor tidak terpengaruh). */
  narasiOtomatis?: boolean
  /** Waktu (ms epoch) pemeriksaan tersimpan itu dibuat. */
  dibuatMs?: number
  model?: string
  modelCadangan: boolean
  modelCampur: boolean
  hakimBerhasil: number
  butirDiperiksa: number
  /** Butir yang belum «terkunci» karena penilai yang berhasil kurang kuat (dinilai ulang lain kali). */
  butirBelumTerkunci: number
  butirPerluDicek: number
  rubrikSumber: 'cache' | 'model' | 'heuristik'
  nilaiUlang: boolean
}

export type TemuanBuktiAi = {
  nomor: number
  label: string
  /** Apa yang benar-benar terlihat/terdengar pada bukti (konkret). */
  isi: string
  kualitas: 'jelas' | 'cukup' | 'buram' | 'tidak_relevan'
  sesuaiPermintaan: 'ya' | 'sebagian' | 'tidak'
}

export type KekuatanAi = { hal: string; bukti: number[] }

export type UsulanKategoriAi = {
  id: string
  nama: string
  /** null = AI/server tidak menilai (observasi, bukti tak ada/tak cukup). */
  skor: number | null
  keyakinan: KeyakinanAi
  alasan: string
  /** Nomor bukti (merujuk `UsulanNilaiAi.bukti[].nomor`). */
  bukti: number[]
  /** Guru sebaiknya memeriksa manual (skor null atau keyakinan rendah). */
  perluDicek: boolean
  /** false = tidak dinilai AI sama sekali (observasi / tanpa bukti). */
  dinilaiAi: boolean
  /** v2: skor semula dari AI, hanya ada bila server MENURUNKANNYA (kalibrasi kelengkapan). */
  skorAi?: number
  /** v2: level kualitas pilihan AI (sangat_baik … belum_tampak). */
  level?: string
  /** v2: temuan konkret AI pada bukti yang relevan untuk kategori ini. */
  pengamatan?: string
  /** v2: kekurangan/area pengembangan spesifik. */
  kekurangan?: string
  /** v2: butir persyaratan kategori beserta statusnya. */
  persyaratan?: ButirAi[]
  /** v2: alasan server menurunkan skor (bila ada). */
  penyesuaian?: string[]
  /** v3: cara skor dihitung dari status butir (server; bukan angka karangan model). */
  hitungan?: string
}

export type BuktiUsulanAi = {
  nomor: number
  label: string
  jenis: 'foto' | 'video'
  slot: number
}

export type UsulanNilaiAi = {
  siswaId: string
  siswaNama: string
  kategori: UsulanKategoriAi[]
  ringkasan: string
  komentarSiswa: string
  /**
   * Poin perbaikan untuk siswa (bahasa SD, siap ditempel ke form «Poin perbaikan»).
   * Kosong bila model tidak mengisi — guru mengisi manual.
   */
  poinPerbaikan?: string[]
  catatanKualitas: string[]
  bukti: BuktiUsulanAi[]
  belumDikumpulkan: string[]
  model: string
  /** Waktu usulan dibuat (ms, sisi klien). */
  dibuatMs: number
  /** v2: hal yang sudah baik (spesifik, bukan pujian umum). */
  kekuatan?: KekuatanAi[]
  /** v2: temuan AI per bukti. */
  temuanBukti?: TemuanBuktiAi[]
  /** v2: kelengkapan tugas berdasarkan instruksi guru, butir demi butir. */
  kelengkapan?: ButirAi[]
  /** Mutu analisis yang dipakai dan taksiran biayanya (dari server). */
  kualitas?: string
  biaya?: BiayaAi | null
  /** v3: hasil tersimpan, cek ganda, model. */
  konsistensi?: KonsistensiTugasAi
}

function pesan(err: unknown): string {
  if (!err || typeof err !== 'object') return 'Gagal menghubungi layanan AI.'
  const e = err as { code?: unknown; message?: unknown }
  const code = String(e.code || '')
  const m = String(e.message || '')
  const rendah = `${code} ${m}`.toLowerCase()
  if (rendah.includes('failed-precondition') || m.includes('belum mengumpulkan')) {
    const bersih = m.replace(/^FirebaseError:\s*/i, '').replace(/^functions\/[\w-]+\s*/i, '').trim()
    return (
      bersih ||
      'Belum ada bukti yang bisa dinilai. Pastikan siswa sudah mengumpulkan (atau mengirim perbaikan).'
    )
  }
  if (rendah.includes('invalid-argument')) {
    return 'ID tugas/siswa tidak valid. Muat ulang halaman lalu coba lagi.'
  }
  if (rendah.includes('permission-denied') || rendah.includes('unauthenticated')) {
    return 'Akun ini tidak berhak memakai penilaian AI, atau sesi sudah habis. Masuk ulang.'
  }
  if (rendah.includes('deadline-exceeded')) {
    return 'Analisis AI memakan waktu terlalu lama. Coba lagi; bila video panjang/besar, periksa manual.'
  }
  if (rendah.includes('resource-exhausted') || rendah.includes('429')) {
    return 'Layanan AI sedang penuh. Tunggu sebentar lalu coba lagi.'
  }
  if (m && m !== 'internal' && !/^FirebaseError$/i.test(m)) {
    return m.replace(/^FirebaseError:\s*/i, '').trim()
  }
  return 'Gagal menilai dengan AI (galat server). Coba lagi atau periksa log Functions.'
}


/**
 * Susun daftar poin perbaikan ramah anak SD dari usulan AI.
 * Prioritas: field poinPerbaikan dari server; jika kosong, turunkan dari alasan kategori
 * yang skornya rendah / perlu dicek agar kotak guru tidak kosong.
 */
export function daftarPoinPerbaikanDariUsulan(u: Pick<UsulanNilaiAi, 'poinPerbaikan' | 'kategori' | 'komentarSiswa'>): string[] {
  const dariServer = (u.poinPerbaikan ?? [])
    .map((x) => String(x || '').trim().replace(/^[-*•\d.)\s]+/, ''))
    .filter((x) => x.length >= 8)
    .slice(0, 8)
  if (dariServer.length >= 2) return dariServer

  const dariKat: string[] = []
  for (const k of u.kategori ?? []) {
    if (!k.dinilaiAi) continue
    const lemah =
      k.perluDicek ||
      k.skor === null ||
      (typeof k.skor === 'number' && k.skor < 85)
    if (!lemah) continue
    const alasan = (k.alasan || '').trim()
    if (alasan.length < 12) continue
    // Ubah nada guru → saran ke siswa (ringkas).
    let saran = k.nama
      ? `Perbaiki bagian «${k.nama}»: ${alasan}`
      : alasan
    if (saran.length > 200) saran = saran.slice(0, 197) + '…'
    if (!dariKat.some((x) => x === saran)) dariKat.push(saran)
    if (dariKat.length >= 5) break
  }

  const gabung = [...dariServer]
  for (const x of dariKat) {
    if (gabung.length >= 6) break
    if (!gabung.some((y) => y.slice(0, 40) === x.slice(0, 40))) gabung.push(x)
  }

  if (gabung.length === 0 && (u.komentarSiswa || '').trim()) {
    // Cadangan terakhir: pecah komentar jadi 1–2 butir pendek
    const k = u.komentarSiswa.trim()
    if (k.length >= 20) gabung.push(k.length > 180 ? k.slice(0, 177) + '…' : k)
  }
  return gabung.slice(0, 8)
}

/** Opsi penilaian ulang: `nilaiUlang` = abaikan hasil tersimpan dan nilai lagi (mengganti hasil tersimpan). */
export type OpsiNilaiAi = { nilaiUlang?: boolean }

type MintaAi = { tugasId: string; siswaId: string; kualitas: string; konsensus: 1 | 3; nilaiUlang: boolean }

export async function usulkanNilaiTugasAi(
  tugasId: string,
  siswaId: string,
  opsi: OpsiNilaiAi = {},
): Promise<UsulanNilaiAi> {
  if (!bolehAiTugas(auth.currentUser?.uid)) {
    throw new Error('Fitur AI tugas tidak tersedia untuk akun Anda.')
  }
  const panggil = httpsCallable<MintaAi, Omit<UsulanNilaiAi, 'dibuatMs'>>(
    getFunctions(app, REGION),
    'nilaiTugasLmsAi',
    { timeout: TIMEOUT_MS },
  )
  try {
    const res = await panggil({
      tugasId,
      siswaId,
      kualitas: bacaKualitasAi(),
      konsensus: bacaKonsensusAi(),
      nilaiUlang: opsi.nilaiUlang === true,
    })
    const d = res.data
    if (!d || !Array.isArray(d.kategori)) throw new Error('Jawaban AI tidak lengkap. Coba lagi.')
    const mentah = (
      Array.isArray(d.poinPerbaikan)
        ? d.poinPerbaikan
        : []
    )
      .map((x) => String(x || '').trim())
      .filter(Boolean)
      .slice(0, 8)
    const sementara = { ...d, poinPerbaikan: mentah, kategori: d.kategori, komentarSiswa: d.komentarSiswa || '' }
    const poinPerbaikan = daftarPoinPerbaikanDariUsulan(sementara as UsulanNilaiAi)
    return { ...d, poinPerbaikan, dibuatMs: Date.now() }
  } catch (e) {
    throw new Error(pesan(e))
  }
}

// ---------------------------------------------------------------------------
// Mode PREDIKAT (tab Pengumpulan): satu predikat keseluruhan dari bukti. Skor per kategori
// diturunkan oleh `generateSkorPerKategoriDariPredikat`; hasilnya hanya masuk DRAF.
// ANTIREGRESI §Tugas.PredikatAi.
// ---------------------------------------------------------------------------

export type UsulanPredikatAi = {
  siswaId: string
  siswaNama: string
  /** Salah satu `daftarPredikat` (sudah divalidasi server). */
  predikat: string
  keyakinan: KeyakinanAi
  /** Keyakinan rendah → guru sebaiknya memeriksa bukti sendiri. */
  perluDicek: boolean
  alasan: string
  komentarSiswa: string
  catatanKualitas: string[]
  bukti: BuktiUsulanAi[]
  belumDikumpulkan: string[]
  daftarPredikat: string[]
  model: string
  dibuatMs: number
  /** v2: predikat semula dari AI, hanya ada bila server MENURUNKANNYA (kalibrasi kelengkapan). */
  predikatAi?: string
  kualitas?: string
  biaya?: BiayaAi | null
  /** v3: cara predikat dihitung dari status butir. */
  hitungan?: string
  konsistensi?: KonsistensiTugasAi
  kekurangan?: string
  /** v2: alasan server menurunkan predikat (bila ada). */
  penyesuaian?: string[]
  /** v2: poin perbaikan untuk siswa (bahasa SD, spesifik). */
  poinPerbaikan?: string[]
  kekuatan?: KekuatanAi[]
  kelengkapan?: ButirAi[]
  temuanBukti?: TemuanBuktiAi[]
}

export async function usulkanPredikatTugasAi(
  tugasId: string,
  siswaId: string,
  opsi: OpsiNilaiAi = {},
): Promise<UsulanPredikatAi> {
  if (!bolehAiTugas(auth.currentUser?.uid)) {
    throw new Error('Fitur AI tugas tidak tersedia untuk akun Anda.')
  }
  const panggil = httpsCallable<MintaAi, Omit<UsulanPredikatAi, 'dibuatMs'>>(
    getFunctions(app, REGION),
    'predikatTugasLmsAi',
    { timeout: TIMEOUT_MS },
  )
  try {
    const res = await panggil({
      tugasId,
      siswaId,
      kualitas: bacaKualitasAi(),
      konsensus: bacaKonsensusAi(),
      nilaiUlang: opsi.nilaiUlang === true,
    })
    const d = res.data
    if (!d || typeof d.predikat !== 'string' || !d.predikat) throw new Error('Jawaban AI tidak lengkap. Coba lagi.')
    return { ...d, dibuatMs: Date.now() }
  } catch (e) {
    throw new Error(pesan(e))
  }
}
