/**
 * Periode akademik — selaras SDM01Penilaian (`periode_akademik`, `config/akademik`).
 * Semester di Penilaian: '1' (ganjil) | '2' (genap). Tahun ajaran: "2026/2027".
 *
 * LMS menyimpan field yang sama di `lms_kuis` / `lms_tugas` agar sinkron nilai
 * ke Penilaian punya konteks semester yang jelas.
 */

export type Semester = '1' | '2'

/** Alias UI / cetak (export kuis memakai ganjil|genap). */
export type SemesterLabel = 'ganjil' | 'genap'

export interface PeriodeAkademik {
  /** ID dokumen, contoh "2026-2027_2" */
  id: string
  /** Format "2026/2027" */
  tahunAjaran: string
  semester: Semester
  aktif: boolean
  label?: string
  isDefault?: boolean
  createdAt?: unknown
  updatedAt?: unknown
}

/** Snapshot ringkas yang dipakai filter & form LMS. */
export interface PeriodeAktif {
  tahunAjaran: string
  semester: Semester
  label: string
  sumber: 'periode_akademik' | 'config' | 'kalender'
}

export function buatIdPeriode(tahunAjaran: string, semester: Semester): string {
  const normal = tahunAjaran.trim().replace(/\//g, '-')
  return `${normal}_${semester}`
}

export function labelSemester(s: Semester): string {
  return s === '2' ? 'Semester 2 (Genap)' : 'Semester 1 (Ganjil)'
}

export function labelPeriode(p: Pick<PeriodeAkademik, 'tahunAjaran' | 'semester' | 'label'>): string {
  if (p.label?.trim()) return p.label.trim()
  return `${labelSemester(p.semester)} ${p.tahunAjaran}`
}

export function semesterKeLabel(s: Semester): SemesterLabel {
  return s === '2' ? 'genap' : 'ganjil'
}

export function labelKeSemester(l: SemesterLabel | string | undefined): Semester | undefined {
  if (l === 'genap' || l === '2') return '2'
  if (l === 'ganjil' || l === '1') return '1'
  return undefined
}

export function semesterValid(v: unknown): Semester | undefined {
  return v === '1' || v === '2' ? v : undefined
}

/**
 * Kalender sekolah Indonesia (SD):
 * Juli (6) – Desember (11) = semester 1 (ganjil)
 * Januari (0) – Juni (5) = semester 2 (genap)
 * Tahun ajaran dimulai Juli: contoh Jan 2027 → 2026/2027 semester 2.
 */
export function periodeDariTanggal(d: Date = new Date()): PeriodeAktif {
  const bulan = d.getMonth() // 0–11
  const tahun = d.getFullYear()
  if (bulan >= 6) {
    // Juli–Des: ganjil tahunAjaran tahun/(tahun+1)
    const ta = `${tahun}/${tahun + 1}`
    return {
      tahunAjaran: ta,
      semester: '1',
      label: labelPeriode({ tahunAjaran: ta, semester: '1' }),
      sumber: 'kalender',
    }
  }
  // Jan–Jun: genap tahunAjaran (tahun-1)/tahun
  const ta = `${tahun - 1}/${tahun}`
  return {
    tahunAjaran: ta,
    semester: '2',
    label: labelPeriode({ tahunAjaran: ta, semester: '2' }),
    sumber: 'kalender',
  }
}

/**
 * Default hardcode selaras Penilaian (Des 2026): genap 2026/2027.
 * Dipakai hanya jika Firestore tidak tersedia dan kalender tidak diinginkan.
 */
export const PERIODE_DEFAULT_SEKOLAH: PeriodeAktif = {
  tahunAjaran: '2026/2027',
  semester: '2',
  label: labelPeriode({ tahunAjaran: '2026/2027', semester: '2' }),
  sumber: 'kalender',
}

/** Field periode pada dokumen kuis/tugas. */
export type BidangPeriode = {
  tahunAjaran?: string
  semester?: Semester
}

export function cocokPeriode(
  doc: BidangPeriode,
  filter: { tahunAjaran?: string; semester?: Semester | 'semua' | 'tanpa' } | null,
): boolean {
  if (!filter || filter.semester === 'semua') return true
  if (filter.semester === 'tanpa') {
    return !doc.tahunAjaran || !doc.semester
  }
  if (filter.tahunAjaran && doc.tahunAjaran && doc.tahunAjaran !== filter.tahunAjaran) {
    return false
  }
  // Setelah cabang 'semua'/'tanpa' di atas, sisa yang valid hanya Semester '1' | '2'.
  const sem = filter.semester
  if (sem === '1' || sem === '2') {
    if (!doc.semester) return false
    return doc.semester === sem
  }
  return true
}
