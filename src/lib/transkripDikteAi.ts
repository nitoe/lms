/**
 * Transkripsi dikte dari rekaman audio via CF transkripDikteLmsAi (Gemini).
 * Hanya akun AI (UID + email) — sama §Offline.DikteAi. ANTIREGRESI §Offline.InputSuara.v2:
 *  - kirim WAV 16 kHz mono; jangan kirim KUNCI JAWABAN (model akan membetulkan jawaban siswa);
 *  - teks soal hanya konteks ejaan istilah.
 */
import { httpsCallable } from 'firebase/functions'
import { auth, functions } from './firebase'
import { bolehAnalisisKuisAi } from './analisisKuisAi'
import { blobKeBase64 } from './rekamDikte'

export type HasilTranskripDikte = {
  teks: string
  kosong: boolean
  adaTidakJelas: boolean
}

export async function transkripDikteDenganAi(input: {
  audio: Blob
  mimeType: string
  durasiDetik?: number
  pertanyaan?: string
  mapel?: string
  tipe?: 'isian' | 'uraian'
}): Promise<HasilTranskripDikte> {
  if (!bolehAnalisisKuisAi(auth.currentUser?.uid)) {
    throw new Error('Transkripsi dikte AI tidak tersedia untuk akun Anda.')
  }
  const audioBase64 = await blobKeBase64(input.audio)

  const fn = httpsCallable<
    {
      audioBase64: string
      mimeType: string
      durasiDetik?: number
      pertanyaan?: string
      mapel?: string
      tipe?: string
    },
    HasilTranskripDikte
  >(functions, 'transkripDikteLmsAi', { timeout: 100_000 })

  try {
    const res = await fn({
      audioBase64,
      mimeType: input.mimeType,
      durasiDetik: input.durasiDetik,
      pertanyaan: input.pertanyaan,
      mapel: input.mapel,
      tipe: input.tipe,
    })
    return {
      teks: String(res.data?.teks ?? '').trim(),
      kosong: !!res.data?.kosong,
      adaTidakJelas: !!res.data?.adaTidakJelas,
    }
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string }
    const msg = err?.message || 'Gagal mentranskripsi rekaman.'
    if (msg.includes('permission-denied') || err?.code === 'functions/permission-denied') {
      throw new Error('Transkripsi dikte AI hanya untuk akun yang diizinkan.')
    }
    if (err?.code === 'functions/not-found') {
      throw new Error('Fungsi transkripsi belum di-deploy (transkripDikteLmsAi). Hubungi admin deploy functions.')
    }
    if (err?.code === 'functions/deadline-exceeded' || /deadline|timeout/i.test(msg)) {
      throw new Error('Transkripsi terlalu lama. Periksa jaringan lalu kirim ulang rekaman.')
    }
    if (msg.includes('GEMINI') || msg.includes('API_KEY')) {
      throw new Error('Layanan AI belum siap (kunci Gemini). Coba lagi nanti atau pakai dikte langsung.')
    }
    throw new Error(msg.replace(/^Firebase:\s*/i, '').replace(/\s*\(.*\)\s*$/, '').trim() || msg)
  }
}

// ---------------------------------------------------------------------------------------------
// Pemeriksaan ketersediaan «Rekam + AI» (tanpa audio, tanpa biaya) — ANTIREGRESI §Offline.InputSuara.v2
// ---------------------------------------------------------------------------------------------

export type KetersediaanRekamAi = { ok: true } | { ok: false; alasan: string }

let memoKetersediaan: { hasil: KetersediaanRekamAi; kedaluwarsa: number } | null = null
let sedangCek: Promise<KetersediaanRekamAi> | null = null
const TTL_GAGAL_MS = 2 * 60 * 1000

export function resetKetersediaanRekamAi(): void {
  memoKetersediaan = null
  sedangCek = null
}

/**
 * Pastikan CF transkripDikteLmsAi sudah di-deploy, akun diizinkan, dan kunci Gemini terpasang SEBELUM guru
 * merekam. Sukses diingat selama halaman terbuka; gagal diingat 2 menit. Galat sementara (jaringan, dll.)
 * dianggap «tersedia» agar tidak memblokir rekaman tanpa bukti. Fungsi lama tanpa `ping` membalas
 * `invalid-argument` → dianggap tersedia.
 */
export function cekRekamAiTersedia(): Promise<KetersediaanRekamAi> {
  const sekarang = Date.now()
  if (memoKetersediaan && (memoKetersediaan.hasil.ok || memoKetersediaan.kedaluwarsa > sekarang)) {
    return Promise.resolve(memoKetersediaan.hasil)
  }
  if (sedangCek) return sedangCek
  if (!bolehAnalisisKuisAi(auth.currentUser?.uid)) {
    return Promise.resolve({ ok: false, alasan: 'akun ini tidak diizinkan memakai AI' })
  }
  const fn = httpsCallable<{ ping: true }, { ok: boolean }>(functions, 'transkripDikteLmsAi', { timeout: 15_000 })
  sedangCek = fn({ ping: true })
    .then((): KetersediaanRekamAi => ({ ok: true }))
    .catch((e: unknown): KetersediaanRekamAi => {
      const kode = (e as { code?: string })?.code ?? ''
      if (kode === 'functions/not-found') return { ok: false, alasan: 'fungsi transkripsi belum di-deploy' }
      if (kode === 'functions/permission-denied') return { ok: false, alasan: 'akun belum diizinkan' }
      if (kode === 'functions/unauthenticated') return { ok: false, alasan: 'sesi masuk berakhir' }
      if (kode === 'functions/failed-precondition') return { ok: false, alasan: 'kunci Gemini belum dikonfigurasi di server' }
      return { ok: true } // invalid-argument (fungsi lama), jaringan, dll.: jangan memblokir
    })
    .then((hasil) => {
      memoKetersediaan = { hasil, kedaluwarsa: Date.now() + TTL_GAGAL_MS }
      sedangCek = null
      return hasil
    })
  return sedangCek
}
