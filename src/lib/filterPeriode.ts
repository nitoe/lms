/**
 * Filter daftar kuis/tugas menurut periode akademik.
 * Query Firestore tetap kelas×mapel; filter semester di klien (ANTIREGRESI §Periode.FilterKlien).
 */
import type { Semester } from '../types/periodeAkademik'
import { cocokPeriode } from '../types/periodeAkademik'

export type FilterPeriodeOpsi =
  | { mode: 'aktif'; tahunAjaran: string; semester: Semester }
  | { mode: 'semua' }
  | { mode: 'tanpa' }
  | { mode: 'pilih'; tahunAjaran: string; semester: Semester }

export function filterByPeriode<T extends { tahunAjaran?: string; semester?: Semester }>(
  list: T[],
  filter: FilterPeriodeOpsi | null | undefined,
): T[] {
  if (!filter || filter.mode === 'semua') return list
  if (filter.mode === 'tanpa') {
    return list.filter((x) => !x.tahunAjaran || !x.semester)
  }
  // aktif | pilih
  return list.filter((x) =>
    cocokPeriode(x, { tahunAjaran: filter.tahunAjaran, semester: filter.semester }),
  )
}

/** Ringkasan untuk banner UI. */
export function ringkasanFilterPeriode(
  total: number,
  filtered: number,
  filter: FilterPeriodeOpsi | null | undefined,
): string | null {
  if (!filter || filter.mode === 'semua') return null
  if (filtered === total) return null
  const hidden = total - filtered
  if (filter.mode === 'tanpa') {
    return `${filtered} tanpa periode · ${hidden} sudah berperiode`
  }
  return `${filtered} ditampilkan · ${hidden} disembunyikan (periode lain / tanpa label)`
}
