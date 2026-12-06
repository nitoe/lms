import { useCallback, useSyncExternalStore } from 'react'

/**
 * Saklar «tampilkan fitur AI» (hanya menyembunyikan dari tampilan, ANTIREGRESI §Pengaturan.SaklarAi).
 *
 * - Hanya akun pemilik AI yang boleh mengatur (UID + email, sama dengan gerbang AI lain).
 * - Disimpan per perangkat/peramban (localStorage), bukan di Firestore: tidak perlu mengubah rules
 *   dan tidak ada data yang berubah. Bawaan: TAMPIL.
 * - Tiga gerbang dasar (bolehAiTugas, bolehGenerateSoalAi, bolehAnalisisKuisAi) memanggil
 *   `aiTampil()`; semua tombol/panel AI lain mengikuti gerbang itu, jadi cukup satu saklar.
 * - Berkas ini TIDAK boleh mengimpor gerbang AI (hindari impor melingkar).
 */
export const UID_PEMILIK_AI = 'v4fQXsqCzYUtHrqcDM0u48sxIfn1'
export const EMAIL_PEMILIK_AI = 'arif.azwar79@gmail.com'

const LS_KEY = 'lms.pengaturan.aiTampil.v1'
const EVENT_UBAH = 'lms-ai-tampil-berubah'

/** Akun yang berhak membuka menu Pengaturan AI. Penegak sebenarnya tetap Cloud Function. */
export function adalahPemilikAi(
  user: { uid?: string | null; email?: string | null } | null | undefined,
): boolean {
  if (!user || user.uid !== UID_PEMILIK_AI) return false
  return (user.email ?? '').trim().toLowerCase() === EMAIL_PEMILIK_AI
}

/** true = fitur AI ditampilkan (bawaan). Aman dipanggil saat render. */
export function aiTampil(): boolean {
  try {
    return localStorage.getItem(LS_KEY) !== '0'
  } catch {
    return true
  }
}

export function setAiTampil(tampil: boolean): void {
  try {
    if (tampil) localStorage.removeItem(LS_KEY)
    else localStorage.setItem(LS_KEY, '0')
  } catch {
    /* mode privat: abaikan */
  }
  try {
    window.dispatchEvent(new Event(EVENT_UBAH))
  } catch {
    /* ignore */
  }
}

function langgan(cb: () => void): () => void {
  window.addEventListener(EVENT_UBAH, cb)
  window.addEventListener('storage', cb)
  return () => {
    window.removeEventListener(EVENT_UBAH, cb)
    window.removeEventListener('storage', cb)
  }
}

/** Hook untuk halaman Pengaturan: [tampil, ubah]. */
export function useAiTampil(): [boolean, (v: boolean) => void] {
  const tampil = useSyncExternalStore(langgan, aiTampil, () => true)
  const ubah = useCallback((v: boolean) => setAiTampil(v), [])
  return [tampil, ubah]
}
