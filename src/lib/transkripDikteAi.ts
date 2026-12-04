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
