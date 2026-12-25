import type { User } from 'firebase/auth'
import type { AppUser } from '../types/user'
import { buatRuangId } from './kelasLms'
import type { TahapTryOutTka } from '../types/kuis'

/**
 * Aturan akses menu TKA (ANTIREGRESI §76, §77, §85, §86, §Tka.IpaTahunIni).
 *
 * TKA = ruang khusus di pipeline kuis LMS. Bank soal bersama untuk seluruh kelas 6
 * (disimpan dengan kelas kanonik «6»).
 *
 * Tahun ajaran ini (keputusan 2026-12-16):
 *   - Mapel aktif (bank, dashboard, kuis baru, siswa): «TKA Matematika» | «TKA Bahasa Indonesia»
 *   - «TKA IPA» hanya historis — tampil di rekap/portal **hanya untuk tahap Try Out II**
 *     (sudah dilaksanakan). Tahap I, III, IV, V tidak memakai IPA.
 *   - UI guru tidak boleh membuka ruang bank IPA (diblok di KelasDetail).
 *
 * PENTING: fungsi ini hanya mengatur TAMPILAN. Penegak sebenarnya adalah firestore.rules
 * (tkaEmailKhusus, tkaGuruKelas6Any, ruangTka). Data Firestore IPA tidak dihapus.
 */

export const KELAS_TKA = ['6A', '6B'] as const
export const KELAS_TKA_BANK = '6'
/** Email yang selalu boleh akses penuh TKA (6A+6B), terlepas dari waliKelas. */
export const EMAIL_AKSES_KHUSUS_TKA_LIST = [
  'arif.azwar79@gmail.com',
  'arif.nitoe@gmail.com',
] as const

/** @deprecated Gunakan EMAIL_AKSES_KHUSUS_TKA_LIST. Dipertahankan untuk kompatibilitas import lama. */
export const EMAIL_AKSES_KHUSUS_TKA = EMAIL_AKSES_KHUSUS_TKA_LIST[0]

/** Semua mapel TKA yang pernah dipakai (termasuk arsip IPA). Tipe & baca data lama. */
export const MAPEL_TKA = ['TKA Matematika', 'TKA Bahasa Indonesia', 'TKA IPA'] as const
export type MapelTkaNama = (typeof MAPEL_TKA)[number]

/**
 * Mapel TKA yang aktif tahun ini (bank, dashboard, kuis baru, daftar siswa).
 * IPA sengaja tidak termasuk.
 */
export const MAPEL_TKA_AKTIF = ['TKA Matematika', 'TKA Bahasa Indonesia'] as const
export type MapelTkaAktif = (typeof MAPEL_TKA_AKTIF)[number]

/** Mapel TKA yang diarsipkan (hanya tahap historis tertentu). */
export const MAPEL_TKA_ARSIP = ['TKA IPA'] as const

/**
 * Materi tetap per mapel TKA (pengganti TP).
 * IPA tetap ada untuk baca data tahap II / sebaran historis.
 */
export const MATERI_TKA: Record<MapelTkaNama, readonly string[]> = {
  'TKA Matematika': ['Bilangan', 'Geometri dan Pengukuran', 'Data'],
  'TKA Bahasa Indonesia': [
    'Pemahaman Tekstual',
    'Pemahaman Inferensial',
    'Evaluasi dan Apresiasi',
  ],
  'TKA IPA': [
    'Pancaindra Manusia',
    'Siklus Hidup dan Pelestarian Makhluk Hidup',
    'Zat dan Wujudnya',
    'Energi dan Perubahannya',
    'Gaya dan Pengaruhnya',
    'Bumi dan Pelestarian SDA',
    'Sistem Organ Manusia',
    'Ekosistem dan Lingkungan',
    'Gelombang Bunyi dan Cahaya',
    'Energi Alternatif',
    'Bumi dan Antariksa',
  ],
}

export const LABEL_MAPEL_TKA: Record<MapelTkaNama, string> = {
  'TKA Matematika': 'Matematika',
  'TKA Bahasa Indonesia': 'Bahasa Indonesia',
  'TKA IPA': 'IPA',
}

export const TIPE_SOAL_TKA = ['pg', 'pgk', 'bs'] as const
export type TipeSoalTka = (typeof TIPE_SOAL_TKA)[number]

const ROLE_GURU_TKA = ['guru', 'guru_akademik']

/** true jika string adalah salah satu mapel TKA (aktif atau arsip). */
export function adalahMapelTka(mapel: string | null | undefined): boolean {
  return !!mapel && (MAPEL_TKA as readonly string[]).includes(mapel)
}

/** true jika mapel TKA masih aktif tahun ini (boleh bank/dashboard/kuis baru). */
export function adalahMapelTkaAktif(mapel: string | null | undefined): boolean {
  return !!mapel && (MAPEL_TKA_AKTIF as readonly string[]).includes(mapel)
}

/**
 * Mapel yang dipakai untuk rekap / ranking / portal pada suatu tahap.
 * Hanya tahap II yang menyertakan IPA (sudah dilaksanakan).
 * Tahap I, III, IV, V = BI + Matematika saja.
 */
export function mapelTkaUntukTahap(tahap: TahapTryOutTka | string | null | undefined): MapelTkaNama[] {
  if (tahap === 'II') return [...MAPEL_TKA]
  return [...MAPEL_TKA_AKTIF]
}

/**
 * true bila ruang bank TKA boleh dibuka dari UI guru.
 * IPA diarsipkan: tidak boleh dibuka (ANTIREGRESI §Tka.IpaTahunIni).
 */
export function bolehBukaRuangTka(mapel: string | null | undefined): boolean {
  return adalahMapelTkaAktif(mapel)
}

export function adalahKelasTka(kelas: string | null | undefined): boolean {
  if (!kelas) return false
  const k = kelas.trim().toUpperCase()
  return (KELAS_TKA as readonly string[]).includes(k) || k === KELAS_TKA_BANK
}

/**
 * Soal baru memakai rumus `$...$` (KaTeX) secara bawaan: semua mapel TKA dan mapel Matematika.
 * Mapel lain: guru mencentang sendiri di editor, atau otomatis saat impor/AI menghasilkan pola rumus
 * (ANTIREGRESI §Soal.MapelSeperti TKA).
 */
export function rumusAktifBawaan(mapel: string | null | undefined): boolean {
  return adalahMapelTka(mapel) || /matematika/i.test(String(mapel ?? ''))
}

export function materiTkaUntuk(mapel: string | null | undefined): readonly string[] {
  if (!mapel || !adalahMapelTka(mapel)) return []
  return MATERI_TKA[mapel as MapelTkaNama] ?? []
}

/**
 * Pengecualian akun uji / admin TKA (`EMAIL_AKSES_KHUSUS_TKA`).
 * Berlaku meski profil adalah wali 5A (bukan 6A/6B) — ANTIREGRESI akses TKA.
 * Hanya ditolak jika profil eksplisit nonaktif.
 */
function emailAksesKhusus(user: User | null, profil: AppUser | null): boolean {
  if (!user) return false
  const em = (user.email || '').toLowerCase().trim()
  if (!em || !(EMAIL_AKSES_KHUSUS_TKA_LIST as readonly string[]).includes(em)) return false
  if (profil && profil.aktif === false) return false
  return true
}

/**
 * Menu & rute staf TKA (bank, kuis, hasil, rekap).
 * - Email khusus TKA → selalu boleh (meski wali 5A).
 * - Selain itu: role guru/guru_akademik + waliKelas memuat 6A dan/atau 6B.
 */
export function bolehAksesTkaStaf(user: User | null, profil: AppUser | null): boolean {
  if (emailAksesKhusus(user, profil)) return true
  if (!profil || profil.aktif === false) return false
  // Admin LMS (role admin) — termasuk arif.nitoe@gmail.com — boleh menu TKA penuh.
  if (profil.role === 'admin') return true
  if (!profil.role || !ROLE_GURU_TKA.includes(profil.role)) return false
  const wali = Array.isArray(profil.waliKelas) ? profil.waliKelas : []
  return KELAS_TKA.some((k) => wali.includes(k))
}

/** @deprecated Gunakan bolehAksesTkaStaf. */
export function kelasTkaDikelola(user: User | null, profil: AppUser | null): string[] {
  if (!bolehAksesTkaStaf(user, profil)) return []
  return [KELAS_TKA_BANK]
}

export function bolehTkaSiswa(kelas: string | null | undefined): boolean {
  if (!kelas) return false
  return (KELAS_TKA as readonly string[]).includes(kelas.trim().toUpperCase())
}

export function ruangTka(mapel: string): { id: string; kelas: string; mapel: string } {
  return { id: buatRuangId(KELAS_TKA_BANK, mapel), kelas: KELAS_TKA_BANK, mapel }
}

/**
 * Kelas rombel yang boleh dilihat di laporan hasil & **rekap nilai** TKA
 * (bukan kelas bank «6»).
 *
 * - Email khusus TKA (`EMAIL_AKSES_KHUSUS_TKA_LIST`) atau admin LMS: **6A dan 6B**.
 * - Wali **6A saja** → hanya `['6A']` (tidak bisa rekap siswa 6B).
 * - Wali **6B saja** → hanya `['6B']`.
 * - Wali keduanya → keduanya.
 *
 * Dipakai UI (HasilKuisPanel, TkaRekap). Rules: `tkaBolehRombelRekap` /
 * `tkaEmailKhusus` harus selaras.
 */
export function kelasHasilTkaBolehDilihat(
  user: User | null,
  profil: AppUser | null,
): string[] {
  if (!bolehAksesTkaStaf(user, profil)) return []
  // Email khusus TKA atau admin LMS: selalu 6A+6B, independent dari waliKelas.
  if (emailAksesKhusus(user, profil) || profil?.role === 'admin') return [...KELAS_TKA]
  const wali = Array.isArray(profil?.waliKelas) ? profil!.waliKelas : []
  return KELAS_TKA.filter((k) => wali.includes(k))
}

/** Alias semantik untuk rekap — sama dengan kelasHasilTkaBolehDilihat. */
export function kelasRekapTkaBolehDilihat(
  user: User | null,
  profil: AppUser | null,
): string[] {
  return kelasHasilTkaBolehDilihat(user, profil)
}

/** true bila user adalah admin TKA (email khusus), bukan admin LMS. */
export function adalahAdminTka(user: User | null, profil: AppUser | null): boolean {
  return emailAksesKhusus(user, profil)
}

/**
 * Publikasikan hasil Try Out ke portal orang tua (per kelas × tahap).
 * Admin LMS, admin TKA (email khusus), atau wali kelas rombel tersebut.
 */
export function bolehPublishTkaOrtu(
  user: User | null,
  profil: AppUser | null,
  kelas: string,
): boolean {
  if (!profil || profil.aktif === false) return false
  const k = String(kelas).toUpperCase()
  if (!(KELAS_TKA as readonly string[]).includes(k)) return false
  if (profil.role === 'admin') return true
  if (emailAksesKhusus(user, profil)) return true
  const wali = Array.isArray(profil.waliKelas) ? profil.waliKelas : []
  return wali.includes(k)
}

/**
 * Tool import rekap try out (`/tka/import-rekap`).
 * - Admin LMS (`role === 'admin'`)
 * - Admin TKA (email khusus `EMAIL_AKSES_KHUSUS_TKA`)
 * Wali 6 biasa **tidak** boleh (hanya input manual per sel di halaman rekap).
 */
export function bolehImportRekapTka(user: User | null, profil: AppUser | null): boolean {
  if (!profil || profil.aktif === false) return false
  if (profil.role === 'admin') return true
  return emailAksesKhusus(user, profil)
}
