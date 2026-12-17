import type { User } from 'firebase/auth'
import type { AppUser } from '../types/user'
import { buatRuangId } from './kelasLms'

/**
 * Aturan akses menu Ujian Sekolah (ANTIREGRESI §Us.Akses).
 *
 * Ujian Sekolah = ruang khusus di pipeline LMS untuk kelas 6.
 * Bank soal & materi bersama 6A+6B (kelas kanonik «6»), TERPISAH dari ruang kelas biasa
 * dan dari TKA, lewat prefix mapel «US …».
 *
 * Tahun ajaran ini:
 *   - Try Out tertulis: 1 kali
 *   - Ujian tertulis + praktik/proyek: semua mapel Penilaian yang berlaku kelas 6
 *   - Tertulis & try-out memakai mekanisme kuis (template TKA)
 *   - Praktik/proyek memakai mekanisme tugas
 *
 * PENTING: fungsi ini hanya mengatur TAMPILAN. Penegak sebenarnya adalah firestore.rules
 * (usEmailKhusus, usGuruWali6, ruangUs). Jangan longgarkan akses di UI tanpa rules.
 */

/** Rombel yang mengikuti Ujian Sekolah. */
export const KELAS_US = ['6A', '6B'] as const

/** Kelas kanonik bank soal & materi US (bersama 6A+6B). */
export const KELAS_US_BANK = '6'

/** Akun uji / admin sistem Ujian Sekolah (sama dengan TKA). */
export const EMAIL_AKSES_KHUSUS_US = 'arif.azwar79@gmail.com'

/**
 * Nama mapel resmi dari Penilaian (`MAPEL_BAWAAN`) yang berlaku kelas 6.
 * Dipakai sebagai dasar; di LMS disimpan dengan prefix «US ».
 */
export const MAPEL_DASAR_US = [
  'Al-Islam',
  'Pendidikan Pancasila',
  'Bahasa Indonesia',
  'Matematika',
  'IPAS',
  'Seni Budaya',
  'PJOK',
  'Bahasa Inggris',
  'Informatika',
  'Koding dan Kecerdasan Artifisial',
  'Bahasa Sunda',
  'Bahasa Arab',
  'Kemuhammadiyahan',
] as const

export type MapelDasarUs = (typeof MAPEL_DASAR_US)[number]

/** Prefix mapel di Firestore / ruang LMS agar tidak bentrok dengan mapel reguler & TKA. */
export const PREFIX_MAPEL_US = 'US '

/** Semua mapel US aktif (dengan prefix). */
export const MAPEL_US = MAPEL_DASAR_US.map((m) => `${PREFIX_MAPEL_US}${m}`) as readonly string[]
export type MapelUsNama = (typeof MAPEL_US)[number]

/** Label tampilan (tanpa prefix) per mapel US. */
export const LABEL_MAPEL_US: Record<string, string> = Object.fromEntries(
  MAPEL_DASAR_US.map((m) => [`${PREFIX_MAPEL_US}${m}`, m]),
)

/** Tiga bentuk penilaian Ujian Sekolah. */
export const BENTUK_US = ['tryout_tertulis', 'ujian_tertulis', 'ujian_praktik'] as const
export type BentukUs = (typeof BENTUK_US)[number]

export const LABEL_BENTUK_US: Record<BentukUs, string> = {
  tryout_tertulis: 'Try Out Tertulis',
  ujian_tertulis: 'Ujian Tertulis',
  ujian_praktik: 'Ujian Praktik / Proyek',
}

/**
 * Try Out Ujian Sekolah tahun ini hanya 1 kali (bukan multi-tahap seperti TKA).
 * Konstanta disiapkan agar nanti mudah diperluas bila kebijakan berubah.
 */
export const TAHAP_TRYOUT_US = ['I'] as const
export type TahapTryOutUs = (typeof TAHAP_TRYOUT_US)[number]

const ROLE_GURU_US = ['guru', 'guru_akademik']

/** true jika string adalah mapel Ujian Sekolah (berprefix «US »). */
export function adalahMapelUs(mapel: string | null | undefined): boolean {
  if (!mapel) return false
  const m = mapel.trim()
  return m.startsWith(PREFIX_MAPEL_US) && (MAPEL_US as readonly string[]).includes(m)
}

/** Nama dasar (tanpa prefix) dari mapel US. */
export function mapelDasarDariUs(mapel: string | null | undefined): string | null {
  if (!mapel || !adalahMapelUs(mapel)) return null
  return mapel.trim().slice(PREFIX_MAPEL_US.length)
}

/** Bangun nama mapel US dari nama dasar Penilaian. */
export function mapelUsDariDasar(dasar: string): string {
  const t = String(dasar || '').trim()
  if (!t) return ''
  if (t.startsWith(PREFIX_MAPEL_US)) return t
  return `${PREFIX_MAPEL_US}${t}`
}

export function adalahKelasUs(kelas: string | null | undefined): boolean {
  if (!kelas) return false
  const k = kelas.trim().toUpperCase()
  return (KELAS_US as readonly string[]).includes(k) || k === KELAS_US_BANK
}

/**
 * Pengecualian akun uji / admin US (`EMAIL_AKSES_KHUSUS_US`).
 * Berlaku meski profil adalah wali non-6 — ANTIREGRESI akses US.
 * Hanya ditolak jika profil eksplisit nonaktif.
 */
function emailAksesKhususUs(user: User | null, profil: AppUser | null): boolean {
  if (!user) return false
  if ((user.email || '').toLowerCase() !== EMAIL_AKSES_KHUSUS_US) return false
  if (profil && profil.aktif === false) return false
  return true
}

/**
 * Menu & rute staf Ujian Sekolah.
 * - Email khusus US → selalu boleh.
 * - Selain itu: role guru/guru_akademik + waliKelas memuat 6A dan/atau 6B.
 */
export function bolehAksesUsStaf(user: User | null, profil: AppUser | null): boolean {
  if (emailAksesKhususUs(user, profil)) return true
  if (!profil || profil.aktif === false) return false
  if (!profil.role || !ROLE_GURU_US.includes(profil.role)) return false
  const wali = Array.isArray(profil.waliKelas) ? profil.waliKelas : []
  return KELAS_US.some((k) => wali.includes(k))
}

/** true bila user adalah admin US (email khusus). */
export function adalahAdminUs(user: User | null, profil: AppUser | null): boolean {
  return emailAksesKhususUs(user, profil)
}

/** Siswa kelas 6A/6B boleh melihat menu & mengerjakan Ujian Sekolah. */
export function bolehUsSiswa(kelas: string | null | undefined): boolean {
  if (!kelas) return false
  return (KELAS_US as readonly string[]).includes(kelas.trim().toUpperCase())
}

/** Ruang bank US per mapel (kelas kanonik «6»). */
export function ruangUs(mapel: string): { id: string; kelas: string; mapel: string } {
  const m = mapelUsDariDasar(mapel) || mapel
  return { id: buatRuangId(KELAS_US_BANK, m), kelas: KELAS_US_BANK, mapel: m }
}

/**
 * Kelas rombel yang boleh dilihat di hasil / rekap US.
 * - Email khusus: 6A dan 6B.
 * - Wali 6A saja → hanya 6A; wali 6B saja → hanya 6B.
 */
export function kelasHasilUsBolehDilihat(
  user: User | null,
  profil: AppUser | null,
): string[] {
  if (!bolehAksesUsStaf(user, profil)) return []
  if (emailAksesKhususUs(user, profil)) return [...KELAS_US]
  const wali = Array.isArray(profil?.waliKelas) ? profil!.waliKelas : []
  return KELAS_US.filter((k) => wali.includes(k))
}

/** Alias semantik untuk rekap. */
export function kelasRekapUsBolehDilihat(
  user: User | null,
  profil: AppUser | null,
): string[] {
  return kelasHasilUsBolehDilihat(user, profil)
}
