/**
 * Periode kerja sesi staf LMS — dipilih di halaman login (pola sama Penilaian).
 *
 * STORAGE_KEY disamakan dengan Penilaian (`sdm01.periodeId`) agar guru yang
 * membuka kedua aplikasi di browser yang sama memakai semester yang konsisten.
 *
 * Bukan pengganti isDefault sekolah; hanya "periode yang sedang dikerjakan".
 * Create kuis/tugas & filter default membaca ini lewat ambilPeriodeKerja().
 */
import {
  ambilPeriodeAktif,
  daftarPeriodeAkademik,
} from './periodeAkademik'
import type { PeriodeAkademik, PeriodeAktif, Semester } from '../types/periodeAkademik'
import { buatIdPeriode, labelPeriode, PERIODE_DEFAULT_SEKOLAH } from '../types/periodeAkademik'

/** Kunci localStorage — SELARAS SDM01Penilaian (src/pages/Login.tsx). */
export const STORAGE_PERIODE_ID = 'sdm01.periodeId'

export function bacaPeriodeIdTersimpan(): string | null {
  try {
    const v = localStorage.getItem(STORAGE_PERIODE_ID)
    return v && v.trim() ? v.trim() : null
  } catch {
    return null
  }
}

export function simpanPeriodeId(id: string): void {
  try {
    localStorage.setItem(STORAGE_PERIODE_ID, id)
  } catch {
    /* private mode */
  }
}

export function hapusPeriodeIdTersimpan(): void {
  try {
    localStorage.removeItem(STORAGE_PERIODE_ID)
  } catch {
    /* ignore */
  }
}

/** Daftar periode aktif (untuk login & switcher). */
export async function daftarPeriodeKerja(): Promise<PeriodeAkademik[]> {
  const all = await daftarPeriodeAkademik()
  const aktif = all.filter((p) => p.aktif !== false && p.tahunAjaran)
  return aktif.length > 0 ? aktif : all.filter((p) => p.tahunAjaran)
}

/**
 * Periode kerja: localStorage → isDefault sekolah → hardcode.
 * Dipakai create kuis/tugas (bidangPeriodeDefault) di luar React tree.
 */
export async function ambilPeriodeKerja(force = false): Promise<PeriodeAktif & { id?: string }> {
  const list = await daftarPeriodeKerja()
  const saved = bacaPeriodeIdTersimpan()
  if (saved) {
    const hit = list.find((p) => p.id === saved)
    if (hit) {
      return {
        id: hit.id,
        tahunAjaran: hit.tahunAjaran,
        semester: hit.semester,
        label: labelPeriode(hit),
        sumber: 'periode_akademik',
      }
    }
  }
  const sekolah = await ambilPeriodeAktif(force)
  const id =
    list.find(
      (p) => p.tahunAjaran === sekolah.tahunAjaran && p.semester === sekolah.semester,
    )?.id ?? buatIdPeriode(sekolah.tahunAjaran, sekolah.semester)
  return { ...sekolah, id }
}

export function periodeKeAktif(p: PeriodeAkademik): PeriodeAktif & { id: string } {
  return {
    id: p.id,
    tahunAjaran: p.tahunAjaran,
    semester: p.semester as Semester,
    label: labelPeriode(p),
    sumber: 'periode_akademik',
  }
}

export { PERIODE_DEFAULT_SEKOLAH, labelPeriode, buatIdPeriode }
