/**
 * Perbaiki teks hasil dikte Web Speech via CF perbaikiDikteLmsAi.
 * Hanya akun AI (UID + email arif.azwar79@gmail.com) — sama §analisis kuis AI.
 */
import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'
import { bolehAnalisisKuisAi } from './analisisKuisAi'
import { auth } from './firebase'

export type HasilPerbaikiDikte = {
  teks: string
}

export async function perbaikiDikteDenganAi(input: {
  teks: string
  pertanyaan?: string
  mapel?: string
  tipe?: 'isian' | 'uraian'
}): Promise<HasilPerbaikiDikte> {
  if (!bolehAnalisisKuisAi(auth.currentUser?.uid)) {
    throw new Error('Perbaiki dikte AI tidak tersedia untuk akun Anda.')
  }
  const teks = String(input.teks || '').trim()
  if (!teks) throw new Error('Teks masih kosong — ketik atau dikte dulu.')

  const fn = httpsCallable<
    {
      teks: string
      pertanyaan?: string
      mapel?: string
      tipe?: string
    },
    HasilPerbaikiDikte
  >(functions, 'perbaikiDikteLmsAi')

  try {
    const res = await fn({
      teks,
      pertanyaan: input.pertanyaan,
      mapel: input.mapel,
      tipe: input.tipe,
    })
    const out = String(res.data?.teks || '').trim()
    if (!out) throw new Error('AI tidak mengembalikan teks.')
    return { teks: out }
  } catch (e: unknown) {
    const err = e as { code?: string; message?: string }
    const msg = err?.message || 'Gagal memperbaiki teks dikte.'
    if (msg.includes('permission-denied') || err?.code === 'functions/permission-denied') {
      throw new Error('Perbaiki dikte AI hanya untuk akun yang diizinkan.')
    }
    if (msg.includes('GEMINI') || msg.includes('API_KEY')) {
      throw new Error('Layanan AI belum siap (kunci Gemini). Coba lagi nanti atau ketik manual.')
    }
    throw new Error(msg.replace(/^Firebase:\s*/i, '').replace(/\s*\(.*\)\s*$/, '').trim() || msg)
  }
}
