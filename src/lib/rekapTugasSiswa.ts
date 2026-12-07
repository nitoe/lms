/**
 * Rekap lintas semua tugas guru untuk satu kelas / satu siswa.
 *
 * Tujuan: guru melihat siapa sudah/belum mengumpulkan & nilai tersimpan, plus ekspor PDF per siswa
 * yang adil — membedakan «masih ada waktu», «lewat tenggat», «penilaian offline», dan «draf nilai
 * tidak ditampilkan». ANTIREGRESI §Tugas.RekapSiswa.
 *
 * Modul data-loading memakai Firebase; pembangun status + HTML cetak murni (bisa diuji tanpa jaringan).
 */
import { daftarKelompokTugas, siswaTercakupPengumpulan, type TugasKelompokDok } from './tugasKelompok'
import { daftarNilaiTugas, type NilaiTugasDok } from './nilaiTugas'
import { daftarPengumpulanTugas, type PengumpulanDok } from './pengumpulan'
import { muatSiswaKelas, type SiswaDasar } from './siswaAuth'
import { alasanTugasDitutup } from './tugasTutup'
import {
  NAMA_JENIS_PENILAIAN_TUGAS,
  normalisasiStatusTugas,
  type JenisPenilaianTugas,
  type TugasLms,
} from '../types/tugas'

const NAMA_SEKOLAH = 'SD Muhammadiyah 01 Kukusan'

/** Status sel rekap — urutan = prioritas tampilan (dinilai > terkumpul > …). */
export type StatusRekapTugas =
  | 'dinilai'
  | 'perbaikan'
  | 'terkumpul_belum_nilai'
  | 'penilaian_offline'
  | 'belum_kumpul'
  | 'lewat_tanpa_kumpul'
  | 'ditutup_tanpa_kumpul'
  | 'tidak_dihitung'

export const LABEL_STATUS_REKAP: Record<StatusRekapTugas, string> = {
  dinilai: 'Sudah dinilai',
  perbaikan: 'Perbaikan',
  terkumpul_belum_nilai: 'Terkumpul · belum dinilai',
  penilaian_offline: 'Penilaian langsung (tanpa pengumpulan LMS)',
  belum_kumpul: 'Belum mengumpulkan (masih ada waktu)',
  lewat_tanpa_kumpul: 'Belum mengumpulkan · tenggat lewat',
  ditutup_tanpa_kumpul: 'Belum mengumpulkan · tugas ditutup',
  tidak_dihitung: 'Tidak dihitung (draf)',
}

export const KETERANGAN_STATUS_REKAP: Record<StatusRekapTugas, string> = {
  dinilai: 'Nilai yang ditampilkan sudah disimpan guru.',
  perbaikan: 'Guru membuka kesempatan perbaikan; nilai sebelumnya tetap tercatat.',
  terkumpul_belum_nilai: 'Bukti sudah masuk; menunggu penilaian guru.',
  penilaian_offline:
    'Tugas berstatus Aktif guru — siswa tidak mengumpulkan di LMS; nilai diisi langsung oleh guru.',
  belum_kumpul: 'Siswa belum mengirim bukti dan tenggat masih terbuka. Bukan nilai gagal.',
  lewat_tanpa_kumpul: 'Tenggat sudah lewat dan belum ada bukti pengumpulan.',
  ditutup_tanpa_kumpul: 'Tugas ditandai selesai/ditutup dan belum ada bukti pengumpulan.',
  tidak_dihitung: 'Tugas masih draf penyusunan; tidak dimasukkan ke rekap siswa.',
}

export type SelRekapTugas = {
  tugasId: string
  judul: string
  mapel: string
  jenis: 'mapel' | 'proyek'
  jenisPenilaian: JenisPenilaianTugas | 'slm'
  labelJenisPenilaian: string
  statusTugas: string
  selesai: boolean
  arsip: boolean
  tenggatMs: number
  tenggatTeks: string
  status: StatusRekapTugas
  labelStatus: string
  /** Nilai yang dipakai (tersimpan); null = belum ada dokumen nilai. */
  nilai: number | null
  predikat: string
  komentar: string
  /** Keterangan tambahan (kelompok, unggah guru, dll.). */
  catatan: string
}

export type RingkasRekapSiswa = {
  dinilai: number
  perbaikan: number
  terkumpulBelumNilai: number
  penilaianOffline: number
  belumKumpul: number
  lewatTanpaKumpul: number
  ditutupTanpaKumpul: number
  /** Rata-rata dari nilai yang sudah dinilai saja (null bila belum ada). */
  rataNilai: number | null
}

export type RekapSiswaDokumen = {
  siswaId: string
  siswaNama: string
  kelas: string
  namaGuru: string
  tahunPelajaran: string
  semester: 'ganjil' | 'genap'
  dicetakPada: string
  sel: SelRekapTugas[]
  ringkas: RingkasRekapSiswa
}

export type OpsiRekapTugas = {
  /** Sertakan tugas arsip (default false). */
  sertakanArsip?: boolean
  /** Sertakan draf murni (default false — draf tidak dihitung agar tidak merugikan siswa). */
  sertakanDraf?: boolean
  namaGuru?: string
  tahunPelajaran?: string
  semester?: 'ganjil' | 'genap'
  /** Filter mapel (kosong = semua mapel tugas di kelas ini). */
  mapel?: string
}

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function tahunOtomatis(): string {
  const d = new Date()
  const y = d.getFullYear()
  // Tahun pelajaran SD biasanya Juli–Juni
  return d.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`
}

function semesterOtomatis(): 'ganjil' | 'genap' {
  const m = new Date().getMonth()
  return m >= 6 && m <= 11 ? 'ganjil' : 'genap'
}

function msDari(v: unknown): number {
  if (!v) return 0
  if (v instanceof Date) return v.getTime() || 0
  if (typeof v === 'object' && v !== null && 'seconds' in v) {
    return Number((v as { seconds: number }).seconds) * 1000
  }
  if (typeof v === 'string' || typeof v === 'number') {
    const t = new Date(v).getTime()
    return Number.isNaN(t) ? 0 : t
  }
  return 0
}

function fmtTenggat(ms: number): string {
  if (!ms) return '—'
  return new Date(ms).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function fmtAngka(n: number, digit = 1): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(digit).replace(/\.0$/, '')
}

function rata(arr: number[]): number | null {
  if (!arr.length) return null
  return Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 10) / 10
}

/** Tugas berlaku untuk rombel ini (kelas utama atau kelasList). */
export function tugasUntukKelas(t: TugasLms, kelas: string): boolean {
  const k = String(kelas).toUpperCase()
  if (String(t.kelas || '').toUpperCase() === k) return true
  return (t.kelasList ?? []).some((x) => String(x).toUpperCase() === k)
}

/**
 * Tugas yang dihitung dalam rekap siswa.
 * Default: bukan draf murni (kecuali sudah selesai), arsip opsional.
 */
export function tugasMasukRekap(t: TugasLms, opsi: OpsiRekapTugas = {}): boolean {
  if (t.arsip && !opsi.sertakanArsip) return false
  const st = normalisasiStatusTugas(t.statusTugas, t.aktif)
  if (st === 'draf' && !t.selesai && !opsi.sertakanDraf) return false
  if (opsi.mapel && t.mapel !== opsi.mapel) return false
  return true
}

export function klasifikasiStatusRekap(input: {
  tugas: TugasLms
  terkumpul: boolean
  nilai: NilaiTugasDok | null | undefined
  sekarang?: number
}): StatusRekapTugas {
  const { tugas, terkumpul, nilai } = input
  const sekarang = input.sekarang ?? Date.now()
  const st = normalisasiStatusTugas(tugas.statusTugas, tugas.aktif)

  if (st === 'draf' && !tugas.selesai) return 'tidak_dihitung'

  // Nilai tersimpan lebih dulu — dokumen ada = sudah dinilai (nilai 0 pun sah).
  if (nilai) {
    if (nilai.bukaPerbaikan === true) return 'perbaikan'
    return 'dinilai'
  }

  if (terkumpul) return 'terkumpul_belum_nilai'

  // Aktif guru tanpa pengumpulan LMS
  if (st === 'aktif_guru') return 'penilaian_offline'

  const ditutup = alasanTugasDitutup(tugas, sekarang)
  if (ditutup === 'selesai') return 'ditutup_tanpa_kumpul'
  if (ditutup === 'tenggat') return 'lewat_tanpa_kumpul'

  const tenggatMs = msDari(tugas.tenggat)
  if (tenggatMs > 0 && sekarang >= tenggatMs) return 'lewat_tanpa_kumpul'

  return 'belum_kumpul'
}

export function bangunSelRekap(input: {
  tugas: TugasLms
  terkumpul: boolean
  nilai: NilaiTugasDok | null | undefined
  catatan?: string
  sekarang?: number
}): SelRekapTugas {
  const { tugas, nilai } = input
  const status = klasifikasiStatusRekap(input)
  const jenisPenilaian = (tugas.jenisPenilaian ?? 'slm') as JenisPenilaianTugas
  const tenggatMs = msDari(tugas.tenggat)
  const nilaiAngka =
    nilai && typeof nilai.nilai === 'number' && Number.isFinite(nilai.nilai) ? nilai.nilai : null

  return {
    tugasId: tugas.id,
    judul: tugas.judul || '(tanpa judul)',
    mapel: tugas.mapel || '',
    jenis: tugas.jenis === 'proyek' ? 'proyek' : 'mapel',
    jenisPenilaian,
    labelJenisPenilaian: NAMA_JENIS_PENILAIAN_TUGAS[jenisPenilaian] ?? jenisPenilaian,
    statusTugas: normalisasiStatusTugas(tugas.statusTugas, tugas.aktif),
    selesai: tugas.selesai === true,
    arsip: tugas.arsip === true,
    tenggatMs,
    tenggatTeks: fmtTenggat(tenggatMs),
    status,
    labelStatus: LABEL_STATUS_REKAP[status],
    nilai: nilaiAngka,
    predikat: nilai?.predikat || '',
    komentar: (nilai?.komentar || '').trim(),
    catatan: (input.catatan || '').trim(),
  }
}

export function ringkasDariSel(sel: SelRekapTugas[]): RingkasRekapSiswa {
  const hitung = (s: StatusRekapTugas) => sel.filter((x) => x.status === s).length
  const nilaiList = sel
    .filter((x) => x.status === 'dinilai' || x.status === 'perbaikan')
    .map((x) => x.nilai)
    .filter((n): n is number => typeof n === 'number')
  return {
    dinilai: hitung('dinilai'),
    perbaikan: hitung('perbaikan'),
    terkumpulBelumNilai: hitung('terkumpul_belum_nilai'),
    penilaianOffline: hitung('penilaian_offline'),
    belumKumpul: hitung('belum_kumpul'),
    lewatTanpaKumpul: hitung('lewat_tanpa_kumpul'),
    ditutupTanpaKumpul: hitung('ditutup_tanpa_kumpul'),
    rataNilai: rata(nilaiList),
  }
}

export function bangunRekapSiswa(input: {
  siswa: SiswaDasar
  sel: SelRekapTugas[]
  opsi?: OpsiRekapTugas
}): RekapSiswaDokumen {
  const o = input.opsi ?? {}
  // Buang «tidak dihitung» dari lembar siswa agar tidak menyesatkan
  const sel = input.sel.filter((s) => s.status !== 'tidak_dihitung')
  return {
    siswaId: input.siswa.id,
    siswaNama: input.siswa.nama,
    kelas: input.siswa.kelas,
    namaGuru: o.namaGuru || '',
    tahunPelajaran: o.tahunPelajaran || tahunOtomatis(),
    semester: o.semester || semesterOtomatis(),
    dicetakPada: new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }),
    sel,
    ringkas: ringkasDariSel(sel),
  }
}

/** Data mentah per tugas untuk membangun matriks kelas. */
export type DataTugasRekap = {
  tugas: TugasLms
  /** siswaId → pengumpulan yang mewakili (sendiri atau lewat kelompok). */
  terkumpulIds: Set<string>
  /** siswaId → catatan (mis. lewat kelompok / unggah guru). */
  catatanKumpul: Map<string, string>
  /** siswaId → nilai tersimpan. */
  nilaiMap: Map<string, NilaiTugasDok>
}

/**
 * Muat pengumpulan + nilai + kelompok untuk satu tugas, lalu petakan ke siswa kelas.
 * Aman: kegagalan per-rombel tidak menggugurkan seluruh rekap.
 */
export async function muatDataTugasRekap(
  tugas: TugasLms,
  kelas: string,
): Promise<DataTugasRekap> {
  const kelasU = String(kelas).toUpperCase()
  let pengumpulan: PengumpulanDok[] = []
  try {
    pengumpulan = await daftarPengumpulanTugas(tugas)
  } catch (e) {
    console.warn('rekap: daftarPengumpulanTugas', tugas.id, e)
    pengumpulan = []
  }

  let kelompok: TugasKelompokDok[] = []
  if (tugas.modeKelompok) {
    try {
      kelompok = await daftarKelompokTugas(tugas.id, kelasU)
    } catch (e) {
      console.warn('rekap: daftarKelompokTugas', tugas.id, e)
      kelompok = []
    }
  }

  const pengirimIds = pengumpulan.map((p) => p.siswaId)
  const tercakup = tugas.modeKelompok
    ? siswaTercakupPengumpulan(pengirimIds, kelompok)
    : new Set(pengirimIds)

  const catatanKumpul = new Map<string, string>()
  const byId = new Map(pengumpulan.map((p) => [p.siswaId, p]))
  for (const sid of tercakup) {
    const dok = byId.get(sid)
    const parts: string[] = []
    if (dok?.diunggahOlehGuru) {
      parts.push(
        dok.diunggahOlehNama
          ? `Bukti diunggah guru (${dok.diunggahOlehNama})`
          : 'Bukti diunggah guru atas nama siswa',
      )
    }
    if (tugas.modeKelompok && !dok) {
      // Tercakup lewat anggota/ketua lain
      const k = kelompok.find(
        (g) => g.ketuaId === sid || (g.anggotaIds ?? []).includes(sid),
      )
      if (k) {
        const pengirim = pengumpulan.find(
          (p) => p.siswaId === k.ketuaId || (k.anggotaIds ?? []).includes(p.siswaId),
        )
        parts.push(
          pengirim
            ? `Terkumpul lewat kelompok (pengirim: ${pengirim.siswaNama || pengirim.siswaId})`
            : 'Terkumpul lewat kelompok',
        )
      }
    } else if (tugas.modeKelompok && dok) {
      parts.push('Pengumpulan kelompok')
    }
    if (parts.length) catatanKumpul.set(sid, parts.join(' · '))
  }

  let nilaiList: NilaiTugasDok[] = []
  try {
    nilaiList = await daftarNilaiTugas(tugas.id, kelasU, tugas.mapel)
  } catch (e) {
    console.warn('rekap: daftarNilaiTugas', tugas.id, e)
    nilaiList = []
  }
  // Hanya nilai yang punya field nilai numerik ATAU predikat/kategori — dokumen kosong diabaikan
  const nilaiMap = new Map<string, NilaiTugasDok>()
  for (const n of nilaiList) {
    const punyaSkor =
      typeof n.nilai === 'number' ||
      (n.nilaiPerKategori && Object.keys(n.nilaiPerKategori).length > 0) ||
      !!n.predikat
    if (punyaSkor) nilaiMap.set(n.siswaId, n)
  }

  return {
    tugas,
    terkumpulIds: tercakup,
    catatanKumpul,
    nilaiMap,
  }
}

export type MatriksRekapKelas = {
  kelas: string
  siswa: SiswaDasar[]
  tugas: TugasLms[]
  dataPerTugas: DataTugasRekap[]
  /** siswaId → daftar sel */
  selPerSiswa: Map<string, SelRekapTugas[]>
}

/** Muat roster + data tugas untuk satu kelas (paralel terbatas). */
export async function bangunMatriksRekapKelas(
  semuaTugas: TugasLms[],
  kelas: string,
  opsi: OpsiRekapTugas = {},
): Promise<MatriksRekapKelas> {
  const kelasU = String(kelas).toUpperCase()
  const tugas = semuaTugas
    .filter((t) => tugasUntukKelas(t, kelasU) && tugasMasukRekap(t, opsi))
    .sort((a, b) => {
      const ma = msDari(a.tenggat) || msDari(a.updatedAt) || 0
      const mb = msDari(b.tenggat) || msDari(b.updatedAt) || 0
      return mb - ma
    })

  const siswa = await muatSiswaKelas(kelasU)

  const dataPerTugas: DataTugasRekap[] = []
  const PARALEL = 4
  for (let i = 0; i < tugas.length; i += PARALEL) {
    const batch = tugas.slice(i, i + PARALEL)
    const hasil = await Promise.all(batch.map((t) => muatDataTugasRekap(t, kelasU)))
    dataPerTugas.push(...hasil)
  }

  const selPerSiswa = new Map<string, SelRekapTugas[]>()
  for (const s of siswa) {
    const sel: SelRekapTugas[] = dataPerTugas.map((d) =>
      bangunSelRekap({
        tugas: d.tugas,
        terkumpul: d.terkumpulIds.has(s.id),
        nilai: d.nilaiMap.get(s.id),
        catatan: d.catatanKumpul.get(s.id),
      }),
    )
    selPerSiswa.set(s.id, sel)
  }

  return { kelas: kelasU, siswa, tugas, dataPerTugas, selPerSiswa }
}

/* ─────────────────────────── HTML / PDF ─────────────────────────── */

/** Versi cetak: lengkap (umpan balik + catatan) atau ringkas (hemat kertas). */
export type VersiCetakRekap = 'lengkap' | 'ringkas'

const LABEL_STATUS_REKAP_RINGKAS: Record<StatusRekapTugas, string> = {
  dinilai: 'Sudah dinilai',
  perbaikan: 'Perbaikan',
  terkumpul_belum_nilai: 'Terkumpul',
  penilaian_offline: 'Penilaian langsung',
  belum_kumpul: 'Belum kumpul',
  lewat_tanpa_kumpul: 'Lewat tenggat',
  ditutup_tanpa_kumpul: 'Ditutup',
  tidak_dihitung: '—',
}

const CSS_REKAP = `
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 0;
    font: 11pt/1.45 "Segoe UI", system-ui, sans-serif;
    color: #0f172a; background: #e2e8f0;
  }
  .no-print { font-size: 13px; }
  .bar-atas {
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
    padding: 10px 16px; background: #0f172a; color: #f8fafc;
  }
  .bar-atas button {
    background: #38bdf8; color: #0f172a; border: 0; border-radius: 8px;
    padding: 8px 14px; font-weight: 700; cursor: pointer;
  }
  .petunjuk { margin: 8px 16px; color: #334155; }
  .lembar {
    background: #fff; width: 210mm; min-height: 297mm; margin: 12px auto; padding: 14mm 12mm;
    box-shadow: 0 2px 12px rgba(15,23,42,.12);
  }
  .kop { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 8px; margin-bottom: 12px; }
  .kop .sekolah { font-size: 13pt; font-weight: 800; letter-spacing: .02em; }
  .kop .judul { font-size: 12pt; font-weight: 700; margin-top: 4px; }
  .kop .meta { font-size: 9.5pt; color: #475569; margin-top: 2px; }
  .identitas {
    display: grid; grid-template-columns: 1fr 1fr; gap: 4px 16px;
    margin: 10px 0 14px; font-size: 10.5pt;
  }
  .identitas b { color: #334155; font-weight: 600; }
  .kartu {
    display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px;
  }
  .kartu .k {
    border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc;
  }
  .kartu .k .n { font-size: 16pt; font-weight: 800; color: #0f172a; }
  .kartu .k .l { font-size: 8.5pt; color: #64748b; }
  table.rekap {
    width: 100%; border-collapse: collapse; font-size: 9.5pt;
  }
  table.rekap th, table.rekap td {
    border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top;
  }
  table.rekap th { background: #f1f5f9; text-align: left; font-weight: 700; }
  table.rekap tr.st-dinilai td.st { color: #166534; font-weight: 600; }
  table.rekap tr.st-perbaikan td.st { color: #a16207; font-weight: 600; }
  table.rekap tr.st-terkumpul_belum_nilai td.st { color: #1d4ed8; }
  table.rekap tr.st-belum_kumpul td.st { color: #64748b; }
  table.rekap tr.st-lewat_tanpa_kumpul td.st,
  table.rekap tr.st-ditutup_tanpa_kumpul td.st { color: #b91c1c; }
  table.rekap tr.st-penilaian_offline td.st { color: #7c3aed; }
  .nilai { font-weight: 700; text-align: center; }
  .catatan-kecil { font-size: 8.5pt; color: #64748b; }
  .legenda {
    margin-top: 14px; padding: 10px 12px; background: #f8fafc; border: 1px solid #e2e8f0;
    border-radius: 8px; font-size: 8.5pt; color: #475569;
  }
  .legenda h4 { margin: 0 0 6px; font-size: 9.5pt; color: #0f172a; }
  .legenda ul { margin: 0; padding-left: 1.1rem; }
  .paraf {
    margin-top: 22px; display: grid; grid-template-columns: 1fr 1fr; gap: 24px;
    font-size: 9.5pt; text-align: center;
  }
  .paraf .kotak { min-height: 70px; }
  .footer-cetak { margin-top: 12px; font-size: 8pt; color: #94a3b8; text-align: center; }

  /* ── Versi ringkas: hemat kertas ── */
  body.mode-ringkas { font: 9pt/1.3 "Segoe UI", system-ui, sans-serif; }
  body.mode-ringkas .lembar {
    min-height: 0; padding: 8mm 8mm 6mm; margin: 8px auto;
  }
  body.mode-ringkas .kop { padding-bottom: 4px; margin-bottom: 6px; }
  body.mode-ringkas .kop .sekolah { font-size: 11pt; }
  body.mode-ringkas .kop .judul { font-size: 10pt; margin-top: 2px; }
  body.mode-ringkas .kop .meta { font-size: 8pt; }
  body.mode-ringkas .identitas {
    gap: 2px 12px; margin: 4px 0 8px; font-size: 9pt;
  }
  body.mode-ringkas .kartu { gap: 4px; margin-bottom: 8px; }
  body.mode-ringkas .kartu .k { padding: 4px 6px; border-radius: 4px; }
  body.mode-ringkas .kartu .k .n { font-size: 12pt; }
  body.mode-ringkas .kartu .k .l { font-size: 7.5pt; }
  body.mode-ringkas table.rekap { font-size: 8pt; }
  body.mode-ringkas table.rekap th,
  body.mode-ringkas table.rekap td { padding: 2px 4px; }
  body.mode-ringkas .catatan-kecil { font-size: 7.5pt; }
  body.mode-ringkas .legenda {
    margin-top: 8px; padding: 6px 8px; font-size: 7.5pt;
  }
  body.mode-ringkas .legenda h4 { font-size: 8pt; margin-bottom: 3px; }
  body.mode-ringkas .paraf {
    margin-top: 10px; gap: 16px; font-size: 8pt;
  }
  body.mode-ringkas .paraf .kotak { min-height: 36px; }
  body.mode-ringkas .footer-cetak { margin-top: 6px; font-size: 7pt; }

  @media print {
    body { background: #fff; }
    .no-print { display: none !important; }
    .lembar {
      width: auto; min-height: 0; margin: 0; padding: 0;
      box-shadow: none; page-break-after: always;
    }
    body.mode-ringkas .lembar { page-break-after: always; }
    .lembar:last-child { page-break-after: auto; }
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
`

export function htmlRekapSiswa(
  d: RekapSiswaDokumen,
  versi: VersiCetakRekap = 'lengkap',
): string {
  const ringkas = versi === 'ringkas'
  const r = d.ringkas
  const labelSt = (s: StatusRekapTugas) =>
    ringkas ? LABEL_STATUS_REKAP_RINGKAS[s] : LABEL_STATUS_REKAP[s]

  const baris = d.sel
    .map((s, i) => {
      const nilaiTeks = s.nilai === null ? '—' : fmtAngka(s.nilai)
      const pred = s.predikat ? esc(s.predikat) : '—'
      // Versi lengkap: catatan pengumpulan + umpan balik guru. Ringkas: tidak.
      const cat = ringkas
        ? ''
        : [s.catatan, s.komentar ? `Umpan balik: ${s.komentar}` : '']
            .filter(Boolean)
            .join(' · ')
      const metaTugas = ringkas
        ? `${esc(s.mapel)} · ${esc(s.jenisPenilaian.toUpperCase())}${s.selesai ? ' · selesai' : ''}`
        : `${esc(s.mapel)} · ${esc(s.labelJenisPenilaian)}${s.arsip ? ' · arsip' : ''}${s.selesai ? ' · selesai' : ''}`
      return `<tr class="st-${s.status}">
        <td>${i + 1}</td>
        <td><b>${esc(s.judul)}</b><div class="catatan-kecil">${metaTugas}</div></td>
        <td>${esc(s.tenggatTeks)}</td>
        <td class="st">${esc(labelSt(s.status))}${cat ? `<div class="catatan-kecil">${esc(cat)}</div>` : ''}</td>
        <td class="nilai">${nilaiTeks}</td>
        <td class="nilai">${pred}</td>
      </tr>`
    })
    .join('\n')

  const legendaLengkap = (
    [
      'dinilai',
      'perbaikan',
      'terkumpul_belum_nilai',
      'penilaian_offline',
      'belum_kumpul',
      'lewat_tanpa_kumpul',
      'ditutup_tanpa_kumpul',
    ] as StatusRekapTugas[]
  )
    .map((k) => `<li><b>${esc(LABEL_STATUS_REKAP[k])}:</b> ${esc(KETERANGAN_STATUS_REKAP[k])}</li>`)
    .join('')

  const legendaHtml = ringkas
    ? `<div class="legenda">
    <h4>Keterangan singkat</h4>
    <p style="margin:0">
      <b>Sudah dinilai</b> = nilai tersimpan.
      <b>Terkumpul</b> = bukti masuk, belum dinilai.
      <b>Penilaian langsung</b> = aktif guru (tanpa kumpul LMS).
      <b>Belum kumpul</b> = masih ada waktu (bukan nilai gagal).
      <b>Lewat/Ditutup</b> = tanpa bukti setelah tenggat atau tugas ditutup.
      Hanya nilai tersimpan yang dicetak.
    </p>
  </div>`
    : `<div class="legenda">
    <h4>Keterangan status (agar tidak disalahartikan)</h4>
    <ul>${legendaLengkap}</ul>
    <p style="margin:8px 0 0">
      Nilai yang ditampilkan hanya yang <b>sudah disimpan</b> guru. Draf penilaian di layar guru tidak ikut tercetak.
      «Belum mengumpulkan (masih ada waktu)» bukan nilai gagal — siswa masih dapat mengirim sebelum tenggat/penutupan.
    </p>
  </div>`

  const parafHtml = ringkas
    ? `<div class="paraf">
    <div class="kotak">Mengetahui,<br>Kepala Sekolah / Wali Kelas<br><br>________________</div>
    <div class="kotak">Guru<br>${esc(d.namaGuru || '')}<br><br>________________</div>
  </div>`
    : `<div class="paraf">
    <div class="kotak">Mengetahui,<br>Kepala Sekolah / Wali Kelas<br><br><br><br>________________</div>
    <div class="kotak">Guru mapel / pembuat tugas<br>${esc(d.namaGuru || '')}<br><br><br><br>________________</div>
  </div>`

  const badgeVersi = ringkas
    ? '<div class="meta">Versi ringkas (tanpa umpan balik · hemat kertas)</div>'
    : ''

  return `<section class="lembar">
  <header class="kop">
    <div class="sekolah">${esc(NAMA_SEKOLAH)}</div>
    <div class="judul">Rekap tugas siswa</div>
    <div class="meta">Tahun pelajaran ${esc(d.tahunPelajaran)} · Semester ${d.semester === 'ganjil' ? 'Ganjil' : 'Genap'}</div>
    ${badgeVersi}
  </header>
  <div class="identitas">
    <div><b>Nama siswa</b><br>${esc(d.siswaNama)}</div>
    <div><b>Kelas</b><br>${esc(d.kelas)}</div>
    <div><b>Guru</b><br>${esc(d.namaGuru || '—')}</div>
    <div><b>Dicetak</b><br>${esc(d.dicetakPada)}</div>
  </div>
  <div class="kartu">
    <div class="k"><div class="n">${r.dinilai + r.perbaikan}</div><div class="l">Sudah dinilai</div></div>
    <div class="k"><div class="n">${r.terkumpulBelumNilai}</div><div class="l">Terkumpul, belum dinilai</div></div>
    <div class="k"><div class="n">${r.belumKumpul}</div><div class="l">Belum kumpul (masih waktu)</div></div>
    <div class="k"><div class="n">${r.lewatTanpaKumpul + r.ditutupTanpaKumpul}</div><div class="l">Lewat / ditutup tanpa kumpul</div></div>
  </div>
  <p class="catatan-kecil" style="margin:0 0 8px">
    Rata-rata nilai tersimpan: <b>${r.rataNilai === null ? '—' : fmtAngka(r.rataNilai)}</b>
    (hanya dari tugas yang sudah dinilai). Jumlah tugas: <b>${d.sel.length}</b>.
  </p>
  <table class="rekap">
    <thead>
      <tr>
        <th style="width:28px">No</th>
        <th>Tugas</th>
        <th style="width:${ringkas ? '72' : '88'}px">Tenggat</th>
        <th>Status</th>
        <th style="width:48px">Nilai</th>
        <th style="width:56px">Predikat</th>
      </tr>
    </thead>
    <tbody>
      ${baris || '<tr><td colspan="6">Tidak ada tugas yang dihitung untuk siswa ini.</td></tr>'}
    </tbody>
  </table>
  ${legendaHtml}
  ${parafHtml}
  <p class="footer-cetak">${esc(NAMA_SEKOLAH)} · Rekap tugas LMS${ringkas ? ' · versi ringkas' : ''} · dicetak ${esc(d.dicetakPada)}</p>
</section>`
}

function dokumenCetak(args: {
  judulBerkas: string
  subjudul: string
  lembar: string[]
  versi: VersiCetakRekap
}): string {
  const modeClass = args.versi === 'ringkas' ? ' mode-ringkas' : ''
  const labelVersi = args.versi === 'ringkas' ? ' (versi ringkas)' : ' (versi lengkap)'
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(args.judulBerkas)}</title>
<style>${CSS_REKAP}</style>
</head>
<body class="${args.versi === 'ringkas' ? 'mode-ringkas' : ''}">
<div class="no-print bar-atas">
  <div>
    <strong>Pratinjau rekap tugas siswa${labelVersi}</strong>
    <span>${esc(args.subjudul)}</span>
  </div>
  <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
</div>
<p class="no-print petunjuk">Pilih tujuan <b>Simpan sebagai PDF</b>, kertas <b>A4</b>, skala <b>100%</b>, aktifkan <b>Grafik latar belakang</b>.${
    args.versi === 'ringkas'
      ? ' Versi <b>ringkas</b>: tanpa umpan balik guru dan catatan pengumpulan — lebih hemat kertas.'
      : ' Versi <b>lengkap</b>: memuat umpan balik guru dan catatan pengumpulan.'
  }</p>
${args.lembar.join('\n')}
</body>
</html>`
}

function tulisPesan(win: Window, pesan: string) {
  win.document.open()
  win.document.write(
    `<!DOCTYPE html><meta charset="utf-8"><title>Rekap</title><body style="font:14px system-ui,sans-serif;padding:24px;color:#334155">${esc(pesan)}</body>`,
  )
  win.document.close()
}

function tulisDokumen(win: Window, html: string) {
  win.document.open()
  win.document.write(html)
  win.document.close()
  try {
    win.focus()
  } catch {
    /* ignore */
  }
}

function pastikanJendela(win: Window | null): Window {
  if (!win || win.closed) {
    throw new Error('Jendela cetak diblokir. Izinkan pop-up untuk situs ini, lalu coba lagi.')
  }
  return win
}

function bersihNamaBerkas(s: string): string {
  return s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110)
}

/**
 * PDF satu siswa. `win` harus dibuka SINKRON di handler klik (`window.open('about:blank','_blank')`).
 * @param versi `lengkap` (default) memuat umpan balik & catatan; `ringkas` hemat kertas.
 */
export function cetakRekapSiswaPdf(
  win: Window | null,
  dok: RekapSiswaDokumen,
  versi: VersiCetakRekap = 'lengkap',
): void {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan rekap…')
  const suf = versi === 'ringkas' ? ' ringkas' : ''
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas: bersihNamaBerkas(`Rekap tugas${suf} ${dok.siswaNama} ${dok.kelas}`),
      subjudul: `${dok.siswaNama} · Kelas ${dok.kelas} · ${dok.sel.length} tugas`,
      lembar: [htmlRekapSiswa(dok, versi)],
      versi,
    }),
  )
}

/**
 * Satu PDF berisi semua siswa kelas (satu lembar per siswa, urut nama).
 */
export function cetakRekapKelasPdf(
  win: Window | null,
  daftar: RekapSiswaDokumen[],
  kelas: string,
  versi: VersiCetakRekap = 'lengkap',
): void {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan rekap kelas…')
  const urut = [...daftar].sort((a, b) => a.siswaNama.localeCompare(b.siswaNama, 'id'))
  if (!urut.length) throw new Error('Tidak ada siswa untuk dicetak.')
  const suf = versi === 'ringkas' ? ' ringkas' : ''
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas: bersihNamaBerkas(`Rekap tugas${suf} kelas ${kelas}`),
      subjudul: `Kelas ${kelas} · ${urut.length} siswa · versi ${versi}`,
      lembar: urut.map((d) => htmlRekapSiswa(d, versi)),
      versi,
    }),
  )
}
