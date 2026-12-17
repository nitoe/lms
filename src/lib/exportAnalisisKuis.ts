/**
 * Ekspor analisis hasil kuis per siswa / per kelas sebagai PDF.
 *
 * PDF dibuat lewat jendela cetak browser («Cetak / Simpan PDF»), bukan Word dan
 * bukan library PDF: mesin cetak Chrome/Edge memberi tata letak A4 yang stabil
 * (pemotongan halaman, lebar kolom, font) — hal yang sulit dijaga pada .doc.
 * Pola sama `cetakHasilLomba` / `cetakKuisPdf`: `window.open` dipanggil SINKRON
 * di handler klik, HTML diisi setelah data siap. ANTIREGRESI §Kuis.ExportAnalisis.
 *
 * Tata letak mengikuti «Contoh template analisis ujian»:
 * kop + kotak paraf, kartu ringkasan (Nilai, Skor, Peringkat, Status, Perlu dicek
 * manual), pilihan ganda dua kolom (salah di atas), isian & uraian dengan catatan
 * di bawah tiap butir, capaian per tujuan pembelajaran (TP).
 */
import type { KuisLms, SoalKuis, JenisPenilaianKuis } from '../types/kuis'
import type { TipeSoal } from '../types/soal'
import { daftarKunciPg } from '../types/soal'
import { teksPolos } from './html'
import {
  agregatPerSoal,
  ringkasPerSiswa,
  skorKe100,
  type JawabanKuis,
} from './jawabanKuis'
import { urutanCetakSoal } from './urutanCetakSoal'
import { ambilPaket } from './soal'

/** TP sebuah butir soal: label «TP 6» + deskripsi tanpa awalan nomor. */
export type InfoTpSoal = { label: string; deskripsi: string }
/** soalId (id di snapshot kuis) → TP. */
export type PetaTpSoal = Record<string, InfoTpSoal>

export type OpsiExportAnalisis = {
  /** Batas ketuntasan (persen). Default 70. */
  kkm?: number
  tahunPelajaran?: string
  semester?: 'ganjil' | 'genap'
  /** Override judul formal (default dari jenis penilaian). */
  judulDokumen?: string
  /** NIS/NISN siswa bila tersedia (opsional). */
  nis?: string
  /**
   * Catatan per soalId (mis. dari analisis AI). Jika kosong, catatan otomatis
   * dibuat untuk setiap isian/uraian.
   */
  catatanPerSoal?: Record<string, string>
  /**
   * Pemetaan butir → TP (dari paket asal soal, lihat `muatPetaTpSoal`).
   * Tanpa ini capaian TP hanya bisa jujur bila kuis memuat satu TP.
   */
  petaTpSoal?: PetaTpSoal
}

export type StatusHasilSoal = 'Benar' | 'Salah' | 'Kurang tepat' | 'Kosong' | 'Perlu dinilai'

export type BarisSoalAnalisis = {
  no: number
  soalId: string
  tipe: TipeSoal
  jawabTeks: string
  kunciTeks: string
  skor: number
  skorMaks: number
  status: StatusHasilSoal
  rataKelas: number
  catatan: string
  /** Jawaban ringkas untuk tabel objektif (huruf opsi / «1S 2B» / «2 dari 3 cocok»). */
  jawabRingkas: string
  kunciRingkas: string
  /** Rincian pernyataan/pasangan yang belum tepat (hanya BS & menjodohkan). */
  rincian: string[]
}

export type CapaianTpAnalisis = {
  label: string
  deskripsi: string
  persenSiswa: number | null
  persenKelas: number | null
}

export type AnalisisSiswaDokumen = {
  sekolah: string
  judulAsesmen: string
  mapel: string
  kelas: string
  tahunPelajaran: string
  siswaNama: string
  nis: string
  nilai100: number
  skor: number
  totalPoin: number
  peringkat: number
  totalSiswa: number
  statusTuntas: string
  perluManual: number
  totalSoal: number
  /** Objektif: pg, pgk, bs, menjodohkan. */
  barisPg: BarisSoalAnalisis[]
  barisIsianUraian: BarisSoalAnalisis[]
  capaianTp: CapaianTpAnalisis[]
  /** Penjelasan bila capaian TP tidak dapat dipisah per butir. */
  catatanTp: string
  percobaan: number
  sumber?: string
}

const HURUF = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const NAMA_SEKOLAH = 'SD Muhammadiyah 01 Kukusan'

function esc(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function judulUtama(jenis: JenisPenilaianKuis | undefined, semester: 'ganjil' | 'genap'): string {
  const sem = semester === 'genap' ? 'Genap' : 'Ganjil'
  const j = jenis ?? 'latihan'
  if (j === 'sts') return `Asesmen Sumatif Tengah Semester ${sem}`
  if (j === 'sas') return `Asesmen Sumatif Akhir Semester ${sem}`
  if (j === 'slm') return 'Asesmen Sumatif Lingkup Materi'
  return 'Asesmen Tertulis Latihan'
}

function semesterOtomatis(kuis: KuisLms): 'ganjil' | 'genap' {
  let tgl = kuis.waktuMulai ? new Date(kuis.waktuMulai) : new Date(NaN)
  if (Number.isNaN(tgl.getTime())) tgl = new Date()
  return tgl.getMonth() >= 6 ? 'ganjil' : 'genap'
}

function tahunOtomatis(): string {
  const d = new Date()
  const y = d.getFullYear()
  // Juli–Des = tahun ajaran y/(y+1); Jan–Jun = (y-1)/y
  return d.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`
}

function fmtAngka(n: number, digit = 1): string {
  if (Number.isInteger(n)) return String(n)
  return n.toLocaleString('id-ID', { maximumFractionDigits: digit })
}

/** Cuplikan teks (potong di batas kata bila memungkinkan). */
function potongKata(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.5 ? slice.slice(0, sp) : slice) + '…'
}

/* ───────────────────────── Teks jawaban & kunci ───────────────────────── */

/** Indeks opsi → huruf A, B, C… (hanya PG / PGK). */
function hurufOpsi(soal: SoalKuis, opsiId: string | undefined | null): string {
  if (!opsiId) return ''
  if (soal.tipe !== 'pg' && soal.tipe !== 'pgk') return ''
  const opsi = soal.opsi
  if (!opsi?.length) return ''
  const i = opsi.findIndex((o) => o.id === opsiId)
  return i >= 0 ? HURUF[i] ?? String(i + 1) : ''
}

/** Label Benar/Salah beserta inisialnya (bila inisial kembar, pakai label penuh). */
function labelBs(soal: { labelBenar?: string; labelSalah?: string }) {
  const b = soal.labelBenar?.trim() || 'Benar'
  const s = soal.labelSalah?.trim() || 'Salah'
  let ib = b.charAt(0).toUpperCase()
  let is = s.charAt(0).toUpperCase()
  if (ib === is) {
    ib = b
    is = s
  }
  return { b, s, ib, is }
}

export function teksJawabanAnalisis(soal: SoalKuis, jawab: unknown): string {
  if (jawab == null || jawab === '') return '(kosong)'
  if (soal.tipe === 'pg') {
    const op = soal.opsi?.find((o) => o.id === jawab)
    return op ? op.teks : String(jawab)
  }
  if (soal.tipe === 'pgk') {
    const ids = Array.isArray(jawab) ? jawab : []
    return (
      ids.map((id) => soal.opsi?.find((o) => o.id === id)?.teks ?? String(id)).join('; ') ||
      '(kosong)'
    )
  }
  if (soal.tipe === 'isian' || soal.tipe === 'uraian') {
    return String(jawab)
  }
  if (soal.tipe === 'bs' && typeof jawab === 'object') {
    const j = jawab as Record<string, boolean>
    const { b, s } = labelBs(soal)
    return (soal.pernyataan ?? [])
      .map((p, i) => `(${i + 1}) ${j[p.id] === true ? b : j[p.id] === false ? s : '?'}`)
      .join('; ')
  }
  if (soal.tipe === 'jodoh' && typeof jawab === 'object') {
    const j = jawab as Record<string, string>
    const pasangan = soal.pasangan ?? []
    return pasangan
      .map((p, i) => {
        const pilih = pasangan.find((x) => x.id === j[p.id])
        const kanan = pilih ? potongKata(teksPolos(pilih.kanan), 40) : '(kosong)'
        return `(${i + 1}) ${potongKata(teksPolos(p.kiri), 36)} → ${kanan}`
      })
      .join('; ')
  }
  return JSON.stringify(jawab)
}

export function teksKunciAnalisis(soal: SoalKuis): string {
  if (soal.tipe === 'pg') {
    const ids = daftarKunciPg(soal.kunci)
    if (!ids.length) return ''
    return ids.map((id) => soal.opsi?.find((o) => o.id === id)?.teks ?? id).join(' / ')
  }
  if (soal.tipe === 'pgk') {
    return (soal.kunci || [])
      .map((id) => soal.opsi?.find((o) => o.id === id)?.teks ?? id)
      .join('; ')
  }
  if (soal.tipe === 'isian') {
    return (soal.kunci || []).join(' / ')
  }
  if (soal.tipe === 'uraian') {
    return soal.kunciJawaban ? teksPolos(soal.kunciJawaban) : ''
  }
  if (soal.tipe === 'bs') {
    const { b, s } = labelBs(soal)
    return (soal.pernyataan ?? []).map((p, i) => `(${i + 1}) ${p.benar ? b : s}`).join('; ')
  }
  if (soal.tipe === 'jodoh') {
    return (soal.pasangan ?? [])
      .map((p, i) => `(${i + 1}) ${potongKata(teksPolos(p.kiri), 28)} → ${potongKata(teksPolos(p.kanan), 28)}`)
      .join('; ')
  }
  return '—'
}

/** Jawaban/kunci ringkas untuk tabel objektif dua kolom + rincian yang belum tepat. */
function ringkasObjektif(
  soal: SoalKuis,
  jawab: unknown,
): { jawab: string; kunci: string; rincian: string[] } {
  const kosong = jawab == null || jawab === '' || (Array.isArray(jawab) && jawab.length === 0)
  if (soal.tipe === 'pg') {
    return {
      jawab: kosong ? '—' : hurufOpsi(soal, typeof jawab === 'string' ? jawab : null) || '?',
      kunci: daftarKunciPg(soal.kunci).map((id) => hurufOpsi(soal, id)).filter(Boolean).join('/') || '?',
      rincian: [],
    }
  }
  if (soal.tipe === 'pgk') {
    const ids = Array.isArray(jawab) ? jawab : []
    const huruf = (arr: string[]) =>
      arr
        .map((id) => hurufOpsi(soal, String(id)))
        .filter(Boolean)
        .sort()
        .join(', ')
    return {
      jawab: kosong ? '—' : huruf(ids.map(String)) || '?',
      kunci: huruf(soal.kunci || []) || '?',
      rincian: [],
    }
  }
  if (soal.tipe === 'bs') {
    const j = (jawab && typeof jawab === 'object' ? jawab : {}) as Record<string, boolean>
    const { b, s, ib, is } = labelBs(soal)
    const pernyataan = soal.pernyataan ?? []
    const rincian: string[] = []
    const jawabStr = pernyataan
      .map((p, i) => {
        const v = j[p.id]
        if (v !== p.benar) {
          const kamu = v === true ? b : v === false ? s : 'kosong'
          rincian.push(
            `(${i + 1}) «${potongKata(teksPolos(p.teks), 80)}» — jawabanmu ${kamu}, seharusnya ${p.benar ? b : s}.`,
          )
        }
        return `${i + 1}${v === true ? ib : v === false ? is : '?'}`
      })
      .join(' ')
    const kunciStr = pernyataan.map((p, i) => `${i + 1}${p.benar ? ib : is}`).join(' ')
    return { jawab: kosong ? '—' : jawabStr, kunci: kunciStr, rincian }
  }
  if (soal.tipe === 'jodoh') {
    const j = (jawab && typeof jawab === 'object' ? jawab : {}) as Record<string, string>
    const pasangan = soal.pasangan ?? []
    const rincian: string[] = []
    let cocok = 0
    pasangan.forEach((p, i) => {
      if (j[p.id] === p.id) {
        cocok += 1
        return
      }
      const pilih = pasangan.find((x) => x.id === j[p.id])
      const kamu = pilih ? `«${potongKata(teksPolos(pilih.kanan), 50)}»` : 'kosong'
      rincian.push(
        `(${i + 1}) «${potongKata(teksPolos(p.kiri), 50)}» — pilihanmu ${kamu}, seharusnya «${potongKata(teksPolos(p.kanan), 50)}».`,
      )
    })
    return {
      jawab: kosong ? '—' : `${cocok} dari ${pasangan.length} cocok`,
      kunci: `${pasangan.length} pasangan`,
      rincian,
    }
  }
  return { jawab: '—', kunci: '—', rincian: [] }
}

/* ───────────────────────── Catatan untuk siswa ───────────────────────── */

/**
 * Catatan untuk siswa (bukan jargon guru) — dipakai bila tidak ada catatan AI.
 * Selalu ada untuk isian/uraian (seperti template), singkat; kunci/pedoman
 * sudah tampil di kolom kunci sehingga tidak diulang.
 */
function catatanUntukSiswa(
  soal: SoalKuis,
  status: StatusHasilSoal,
  jawabTeks: string,
  skor: number,
  skorMaks: number,
): string {
  if (status === 'Kosong') return 'Soal ini belum diisi.'
  if (status === 'Perlu dinilai') return 'Jawaban sudah masuk dan menunggu penilaian guru.'
  if (soal.tipe === 'isian') {
    if (status === 'Benar') return 'Jawabanmu sudah sesuai kunci.'
    if (status === 'Salah') {
      return `Jawabanmu «${potongKata(jawabTeks, 60)}» belum sesuai kunci. Bandingkan dengan kunci di samping.`
    }
    return `Jawabanmu mendekati kunci, skor ${fmtAngka(skor)} dari ${fmtAngka(skorMaks)}.`
  }
  if (soal.tipe === 'uraian') {
    if (status === 'Benar') return 'Jawabanmu sudah memenuhi pedoman penskoran.'
    if (status === 'Salah') {
      return 'Jawabanmu belum memenuhi poin penilaian. Cocokkan dengan pedoman di samping.'
    }
    return (
      `Skor ${fmtAngka(skor)} dari ${fmtAngka(skorMaks)}: sebagian poin sudah terpenuhi, ` +
      `tetapi jawaban belum lengkap. Cocokkan dengan pedoman di samping.`
    )
  }
  return ''
}

function statusHasil(
  d: { benar?: boolean; skor?: number; butuhManual?: boolean } | undefined,
  skorMaks: number,
  adaJawaban: boolean,
): StatusHasilSoal {
  if (!d && !adaJawaban) return 'Kosong'
  if (d?.butuhManual && (d.skor === undefined || d.skor === null)) return 'Perlu dinilai'
  const skor = Number(d?.skor) || 0
  if (d?.benar === true || skor >= skorMaks - 1e-9) return 'Benar'
  if (skor <= 0) return adaJawaban ? 'Salah' : 'Kosong'
  return 'Kurang tepat'
}

/* ───────────────────────── Capaian per TP ───────────────────────── */

/**
 * Pisahkan «TP 6. Mempraktikkan …» menjadi label «TP 6» + deskripsi.
 * Nama TP di kuis/paket sering sudah memuat awalan «TP n.» — jangan diberi label ganda.
 */
export function pecahLabelTp(teks: string, nomor?: number | string): InfoTpSoal {
  const t = String(teks ?? '').replace(/\s+/g, ' ').trim()
  const m = t.match(/^TP\s*([0-9]+(?:[.,][0-9]+)?)\s*[.:)\-–—]*\s*(.*)$/i)
  if (m) return { label: `TP ${m[1]}`, deskripsi: m[2].trim() || t }
  if (nomor !== undefined && nomor !== null && String(nomor).trim() !== '') {
    return { label: `TP ${nomor}`, deskripsi: t }
  }
  return { label: '', deskripsi: t }
}

/**
 * Peta butir → TP dari paket asal soal (`sumberPaketId`), pola sama kisi-kisi.
 * Paket yang tak terbaca / tanpa TP dilewati (butir itu tidak masuk capaian TP).
 * Paket dengan banyak TP memakai TP utama (`tpNomor`/`tpNama`).
 */
export async function muatPetaTpSoal(kuis: KuisLms): Promise<PetaTpSoal> {
  const soalList = kuis.soal ?? []
  const idPaket = [...new Set(soalList.map((s) => s.sumberPaketId).filter(Boolean))]
  const peta = new Map<string, InfoTpSoal | null>()
  await Promise.all(
    idPaket.map(async (id) => {
      try {
        const p = await ambilPaket(id)
        if (!p || (!p.tpNama && !p.tpNomor)) {
          peta.set(id, null)
          return
        }
        peta.set(id, pecahLabelTp(p.tpNama || '', p.tpNomor))
      } catch {
        peta.set(id, null)
      }
    }),
  )
  const out: PetaTpSoal = {}
  for (const s of soalList) {
    const info = peta.get(s.sumberPaketId)
    if (info) out[s.id] = info
  }
  return out
}

function urutNomorTp(label: string): number {
  const m = label.match(/\d+(?:[.,]\d+)?/)
  return m ? Number(m[0].replace(',', '.')) : Number.MAX_SAFE_INTEGER
}

function bulat1(n: number): number {
  return Math.round(n * 10) / 10
}

function hitungCapaianTp(args: {
  kuis: KuisLms
  soalList: SoalKuis[]
  jawaban: JawabanKuis
  ringkas: JawabanKuis[]
  peta: PetaTpSoal | undefined
  nilai100: number
  rataKelas: number | null
}): { capaian: CapaianTpAnalisis[]; catatan: string } {
  const { kuis, soalList, jawaban, ringkas, peta, nilai100, rataKelas } = args

  // 1) Capaian per TP dari butir (bila paket asal diketahui).
  type Grup = { label: string; deskripsi: string; ids: string[]; maks: number }
  const grup = new Map<string, Grup>()
  for (const s of soalList) {
    const info = peta?.[s.id]
    if (!info) continue
    const kunci = `${info.label}|${info.deskripsi}`
    const g = grup.get(kunci) ?? { label: info.label, deskripsi: info.deskripsi, ids: [], maks: 0 }
    g.ids.push(s.id)
    g.maks += Number(s.poin) || 0
    grup.set(kunci, g)
  }
  if (grup.size > 0) {
    const detailSiswa = new Map((jawaban.detail ?? []).map((d) => [d.soalId, d]))
    const detailKelas = ringkas.map((j) => new Map((j.detail ?? []).map((d) => [d.soalId, d])))
    const urut = [...grup.values()].sort((a, b) => urutNomorTp(a.label) - urutNomorTp(b.label))
    const capaian = urut.map((g, i) => {
      let skorSiswa = 0
      for (const id of g.ids) skorSiswa += Number(detailSiswa.get(id)?.skor) || 0
      let skorKelas = 0
      for (const m of detailKelas) for (const id of g.ids) skorKelas += Number(m.get(id)?.skor) || 0
      const n = detailKelas.length
      return {
        label: g.label || `TP ${i + 1}`,
        deskripsi: g.deskripsi,
        persenSiswa: g.maks > 0 ? bulat1((skorSiswa / g.maks) * 100) : null,
        persenKelas: g.maks > 0 && n > 0 ? bulat1((skorKelas / (n * g.maks)) * 100) : null,
      }
    })
    return { capaian, catatan: '' }
  }

  // 2) Tanpa pemetaan butir: jujur — satu TP = nilai keseluruhan, banyak TP = baris «Total».
  const nama = (kuis.tpNamaList ?? []).filter(Boolean)
  const daftar = nama.length > 0 ? nama : (kuis.tpIds ?? []).filter(Boolean)
  if (daftar.length === 1) {
    const info = pecahLabelTp(daftar[0])
    return {
      capaian: [
        {
          label: info.label || 'TP',
          deskripsi: info.deskripsi,
          persenSiswa: nilai100,
          persenKelas: rataKelas,
        },
      ],
      catatan: '',
    }
  }
  if (daftar.length === 0) {
    return {
      capaian: [
        { label: 'Total', deskripsi: kuis.judul || 'Capaian kuis', persenSiswa: nilai100, persenKelas: rataKelas },
      ],
      catatan: '',
    }
  }
  return {
    capaian: [
      {
        label: 'Total',
        deskripsi: daftar.map((x) => potongKata(x, 90)).join('; '),
        persenSiswa: nilai100,
        persenKelas: rataKelas,
      },
    ],
    catatan:
      'Kuis ini memuat beberapa TP, tetapi butir soal belum terhubung ke TP tertentu (paket asal tidak terbaca atau tanpa TP). Angka di atas adalah nilai keseluruhan.',
  }
}

/* ───────────────────────── Penyusunan data ───────────────────────── */

/**
 * Susun data analisis satu siswa dari jawaban + daftar jawaban kelas (untuk rata-rata & peringkat).
 * `semuaJawaban` boleh memuat banyak percobaan — dihitung ulang per siswa (ringkasPerSiswa).
 */
export function bangunAnalisisSiswa(
  kuis: KuisLms,
  jawaban: JawabanKuis,
  semuaJawaban: JawabanKuis[],
  opsi: OpsiExportAnalisis = {},
): AnalisisSiswaDokumen {
  const soalList = kuis.soal ?? []
  const kkm = opsi.kkm ?? 70
  const semester = opsi.semester ?? semesterOtomatis(kuis)
  const tahun = opsi.tahunPelajaran?.trim() || tahunOtomatis()
  const judul =
    opsi.judulDokumen?.trim() || `${judulUtama(kuis.jenisPenilaian, semester)} ${tahun}`

  const ringkas = ringkasPerSiswa(semuaJawaban)
  const nilaiSemua = ringkas.map((j) => skorKe100(j.skorOtomatis, j.totalPoin || 1))
  const nilai100 = skorKe100(jawaban.skorOtomatis, jawaban.totalPoin || 1)
  const statusTuntas = nilai100 >= kkm ? 'Tuntas' : 'Belum tuntas'

  // Peringkat kompetisi (1, 2, 2, 4): nilai sama = peringkat sama.
  const totalSiswa = Math.max(ringkas.length, 1)
  const peringkat = 1 + nilaiSemua.filter((n) => n > nilai100 + 1e-9).length
  const rataKelasNilai =
    nilaiSemua.length > 0 ? bulat1(nilaiSemua.reduce((a, b) => a + b, 0) / nilaiSemua.length) : null

  const soalCetak = urutanCetakSoal(soalList)
  const agregat = agregatPerSoal(ringkas, soalList.map((s) => s.id))
  const detailById = new Map((jawaban.detail ?? []).map((d) => [d.soalId, d]))
  const catatanMap = opsi.catatanPerSoal ?? {}

  // Nomor = nomor lembar cetak (objektif → isian → uraian), bukan indeks array kuis.soal.
  const barisSemua: BarisSoalAnalisis[] = soalCetak.map(({ s, no }) => {
    const d = detailById.get(s.id)
    const jawabRaw = jawaban.jawaban?.[s.id]
    const adaJawaban =
      jawabRaw !== undefined &&
      jawabRaw !== null &&
      jawabRaw !== '' &&
      !(Array.isArray(jawabRaw) && jawabRaw.length === 0)
    const skorMaks = Number(s.poin) || 1
    const skor = typeof d?.skor === 'number' ? d.skor : 0
    const status = statusHasil(d, skorMaks, adaJawaban)
    const jawabTeks = teksJawabanAnalisis(s, jawabRaw)
    const kunciTeks = teksKunciAnalisis(s)
    const ringk = ringkasObjektif(s, jawabRaw)
    const objektif = s.tipe !== 'isian' && s.tipe !== 'uraian'
    const catatanAi = catatanMap[s.id]?.trim()
    return {
      no,
      soalId: s.id,
      tipe: s.tipe,
      jawabTeks,
      kunciTeks,
      skor,
      skorMaks,
      status,
      rataKelas: agregat[s.id]?.rataSkor ?? 0,
      catatan: objektif
        ? catatanAi || ''
        : catatanAi || catatanUntukSiswa(s, status, jawabTeks, skor, skorMaks),
      jawabRingkas: ringk.jawab,
      kunciRingkas: ringk.kunci,
      rincian: status === 'Benar' ? [] : ringk.rincian,
    }
  })

  const isObjektif = (t: TipeSoal) => t === 'pg' || t === 'pgk' || t === 'bs' || t === 'jodoh'
  const barisPg = barisSemua.filter((b) => isObjektif(b.tipe))
  const barisIsianUraian = barisSemua.filter((b) => b.tipe === 'isian' || b.tipe === 'uraian')

  // Salah / kurang tepat / perlu dinilai di atas, lalu kosong, lalu benar (template).
  const urutPrioritas = (b: BarisSoalAnalisis) => {
    if (b.status === 'Salah' || b.status === 'Kurang tepat' || b.status === 'Perlu dinilai') return 0
    if (b.status === 'Kosong') return 1
    return 2
  }
  barisPg.sort((a, b) => urutPrioritas(a) - urutPrioritas(b) || a.no - b.no)
  barisIsianUraian.sort((a, b) => urutPrioritas(a) - urutPrioritas(b) || a.no - b.no)

  // «Perlu dicek manual»: butir yang ditandai manual ATAU isian/uraian belum penuh skor.
  const idManual = new Set<string>()
  for (const d of jawaban.detail ?? []) if (d.butuhManual) idManual.add(d.soalId)
  for (const b of barisIsianUraian) {
    if (b.status === 'Perlu dinilai' || b.status === 'Kurang tepat') idManual.add(b.soalId)
  }

  const tp = hitungCapaianTp({
    kuis,
    soalList,
    jawaban,
    ringkas,
    peta: opsi.petaTpSoal,
    nilai100,
    rataKelas: rataKelasNilai,
  })

  return {
    sekolah: NAMA_SEKOLAH,
    judulAsesmen: judul,
    mapel: kuis.mapel || '',
    kelas: jawaban.kelas || kuis.kelas || '',
    tahunPelajaran: tahun,
    siswaNama: jawaban.siswaNama || '',
    nis: opsi.nis?.trim() || jawaban.siswaId || '',
    nilai100,
    skor: jawaban.skorOtomatis,
    totalPoin: jawaban.totalPoin,
    peringkat,
    totalSiswa,
    statusTuntas,
    perluManual: idManual.size,
    totalSoal: soalList.length,
    barisPg,
    barisIsianUraian,
    capaianTp: tp.capaian,
    catatanTp: tp.catatan,
    percobaan: jawaban.percobaan || 1,
    sumber: jawaban.sumber,
  }
}

/* ───────────────────────── HTML laporan ───────────────────────── */

function kelasStatus(status: StatusHasilSoal): string {
  if (status === 'Benar') return 'benar'
  if (status === 'Salah') return 'salah'
  if (status === 'Kurang tepat') return 'kurang'
  if (status === 'Perlu dinilai') return 'manual'
  return 'kosong'
}

function potongTampil(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.6 ? slice.slice(0, sp) : slice) + '…'
}

/** Satu sisi (kiri/kanan) baris tabel objektif; kosong bila tidak ada butir. */
function selObjektif(b: BarisSoalAnalisis | undefined): string {
  if (!b) return '<td></td><td></td><td></td><td></td><td></td><td></td>'
  const st = kelasStatus(b.status)
  return `<td class="c no">${b.no}</td>
  <td class="c">${esc(b.jawabRingkas)}</td>
  <td class="c">${esc(b.kunciRingkas)}</td>
  <td class="c">${fmtAngka(b.skor)} / ${fmtAngka(b.skorMaks)}</td>
  <td class="c st-${st}">${esc(b.status)}</td>
  <td class="c">${fmtAngka(b.rataKelas, 2)}</td>`
}

/**
 * HTML badan laporan (satu siswa, satu «lembar») — mengikuti template:
 * kop, kartu ringkasan, objektif dua kolom, isian/uraian + catatan, capaian TP.
 */
export function htmlAnalisisSiswa(d: AnalisisSiswaDokumen): string {
  const half = Math.ceil(d.barisPg.length / 2)
  const barisObj: string[] = []
  for (let i = 0; i < half; i++) {
    barisObj.push(
      `<tr>${selObjektif(d.barisPg[i])}<td class="gap"></td>${selObjektif(d.barisPg[half + i])}</tr>`,
    )
  }

  const objRincian = d.barisPg.filter(
    (b) => b.rincian.length > 0 || (b.catatan && b.status !== 'Benar'),
  )
  const rincianHtml = objRincian
    .map((b) => {
      const jenis = b.tipe === 'bs' ? 'Benar / Salah' : b.tipe === 'jodoh' ? 'Menjodohkan' : 'Objektif'
      const baris = b.rincian.map((r) => `<div>${esc(r)}</div>`).join('')
      const cat = b.catatan ? `<div class="cat">Catatan: ${esc(b.catatan)}</div>` : ''
      return `<tr>
  <td class="c no">${b.no}</td>
  <td class="c">${esc(jenis)}</td>
  <td>${baris}${cat}</td>
</tr>`
    })
    .join('')

  const barisIsian = d.barisIsianUraian
    .map((b) => {
      const st = kelasStatus(b.status)
      const uraian = b.tipe === 'uraian'
      const jawab = potongTampil(b.jawabTeks, uraian ? 700 : 160)
      const kunci = uraian
        ? b.kunciTeks
          ? `<span class="pedoman">${esc(potongTampil(b.kunciTeks, 280))}</span>`
          : '<span class="pedoman">(pedoman penskoran)</span>'
        : esc(potongTampil(b.kunciTeks, 120))
      return `<tbody class="butir">
<tr>
  <td class="c no">${b.no}</td>
  <td class="c">${uraian ? 'Uraian' : 'Isian'}</td>
  <td class="jwb">${esc(jawab)}</td>
  <td>${kunci}</td>
  <td class="c">${fmtAngka(b.skor)} / ${fmtAngka(b.skorMaks)}</td>
  <td class="c st-${st}">${esc(b.status)}</td>
  <td class="c">${fmtAngka(b.rataKelas, 2)}</td>
</tr>
${b.catatan ? `<tr class="trcat"><td></td><td colspan="6" class="cat">Catatan: ${esc(b.catatan)}</td></tr>` : ''}
</tbody>`
    })
    .join('\n')

  const tpHtml = d.capaianTp
    .map(
      (t) => `<tr>
  <td class="c">${esc(t.label)}</td>
  <td>${esc(t.deskripsi)}</td>
  <td class="c">${t.persenSiswa == null ? '—' : fmtAngka(t.persenSiswa) + '%'}</td>
  <td class="c">${t.persenKelas == null ? '—' : fmtAngka(t.persenKelas) + '%'}</td>
</tr>`,
    )
    .join('')

  const tuntas = d.statusTuntas === 'Tuntas'
  const meta = [d.mapel, d.kelas ? `Kelas ${d.kelas}` : '', d.tahunPelajaran]
    .filter(Boolean)
    .join(' · ')
  const offline = (d.sumber || '').toLowerCase() === 'offline'
  const kaki = [
    offline ? 'Hasil input offline' : d.percobaan > 1 ? `Percobaan #${d.percobaan}` : '',
    `Dicetak ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    'LMS SD Muhammadiyah 01 Kukusan',
  ]
    .filter(Boolean)
    .join(' · ')

  return `<section class="lembar">
<header class="kop">
  <div class="paraf"><span>Paraf Guru</span></div>
  <div class="kop-sekolah">${esc(d.sekolah)}</div>
  <div class="kop-judul">${esc(d.judulAsesmen)}</div>
  <div class="kop-meta">${esc(meta)}</div>
</header>

<div class="identitas">Nama: <b>${esc(d.siswaNama)}</b><span class="nis">NIS: <b>${esc(d.nis || '—')}</b></span></div>

<div class="kartu-baris">
  <div class="kartu nilai"><span class="k">Nilai</span><span class="v">${fmtAngka(d.nilai100)}</span></div>
  <div class="kartu"><span class="k">Skor</span><span class="v">${fmtAngka(d.skor)} dari ${fmtAngka(d.totalPoin)}</span></div>
  <div class="kartu"><span class="k">Peringkat</span><span class="v">${d.peringkat} dari ${d.totalSiswa}</span></div>
  <div class="kartu"><span class="k">Status</span><span class="v ${tuntas ? 'ok' : 'tdk'}">${esc(d.statusTuntas)}</span></div>
  <div class="kartu"><span class="k">Perlu dicek manual</span><span class="v">${d.perluManual} dari ${d.totalSoal} soal</span></div>
</div>

<p class="judul-rincian">Rincian per soal (salah dan kurang tepat di atas)</p>

${
  d.barisPg.length
    ? `<p class="sub">Pilihan ganda &amp; objektif lain</p>
<table class="grid obj">
  <colgroup>
    <col class="o-no" /><col class="o-jwb" /><col class="o-kunci" /><col class="o-skor" /><col class="o-hasil" /><col class="o-rata" />
    <col class="o-gap" />
    <col class="o-no" /><col class="o-jwb" /><col class="o-kunci" /><col class="o-skor" /><col class="o-hasil" /><col class="o-rata" />
  </colgroup>
  <thead><tr>
    <th>No</th><th>Jawab</th><th>Kunci</th><th>Skor</th><th>Hasil</th><th>Rata-rata kelas</th>
    <th class="gap"></th>
    <th>No</th><th>Jawab</th><th>Kunci</th><th>Skor</th><th>Hasil</th><th>Rata-rata kelas</th>
  </tr></thead>
  <tbody>${barisObj.join('')}</tbody>
</table>`
    : ''
}

${
  objRincian.length
    ? `<p class="sub">Rincian butir objektif yang belum tepat</p>
<table class="grid rin">
  <colgroup><col class="r-no" /><col class="r-jenis" /><col class="r-isi" /></colgroup>
  <thead><tr><th>No</th><th>Bentuk</th><th>Yang perlu ditinjau</th></tr></thead>
  <tbody>${rincianHtml}</tbody>
</table>`
    : ''
}

${
  d.barisIsianUraian.length
    ? `<p class="sub">Isian dan uraian</p>
<table class="grid isi">
  <colgroup>
    <col class="i-no" /><col class="i-tipe" /><col class="i-jwb" /><col class="i-kunci" /><col class="i-skor" /><col class="i-hasil" /><col class="i-rata" />
  </colgroup>
  <thead><tr><th>No</th><th>Tipe</th><th>Jawaban siswa</th><th>Kunci / pedoman</th><th>Skor</th><th>Status</th><th>Rata-rata kelas</th></tr></thead>
  ${barisIsian}
</table>`
    : ''
}

${
  d.capaianTp.length
    ? `<p class="sub tp-judul">Capaian per tujuan pembelajaran</p>
<table class="grid tp">
  <colgroup><col class="t-tp" /><col class="t-desc" /><col class="t-pct" /><col class="t-pct" /></colgroup>
  <thead><tr><th>TP</th><th>Deskripsi</th><th>Siswa</th><th>Kelas</th></tr></thead>
  <tbody>${tpHtml}</tbody>
</table>
${d.catatanTp ? `<p class="catatan-tp">${esc(d.catatanTp)}</p>` : ''}`
    : ''
}

<p class="kaki">${esc(kaki)}</p>
</section>`
}

const CSS_ANALISIS = `
  @page { size: A4 portrait; margin: 10mm 11mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', 'Noto Sans', Roboto, 'Helvetica Neue', Arial, sans-serif;
    font-size: 11pt; line-height: 1.3; color: #1e293b; background: #e2e8f0;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .no-print { font-size: 13px; }
  .bar {
    position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;
    justify-content: space-between; padding: 10px 16px; background: #282768; color: #fff;
  }
  .bar strong { display: block; font-size: 14px; }
  .bar span { font-size: 12px; opacity: .9; }
  .bar button {
    border: 0; border-radius: 999px; padding: 9px 20px; font: 700 13px inherit;
    background: #fff; color: #282768; cursor: pointer; white-space: nowrap;
  }
  .bar button:hover { background: #eef2ff; }
  .petunjuk { max-width: 210mm; margin: 8px auto 0; padding: 0 4px; font-size: 12px; color: #475569; }

  .lembar {
    width: 210mm; min-height: 297mm; margin: 10px auto; padding: 10mm 11mm 12mm;
    background: #fff; box-shadow: 0 2px 14px rgba(15,23,42,.14);
  }
  .lembar + .lembar { break-before: page; page-break-before: always; }

  /* Padding kiri-kanan simetris menyisakan ruang kotak paraf agar teks kop tidak menabraknya. */
  .kop { position: relative; text-align: center; padding: 0 39mm 3mm; min-height: 20mm; border-bottom: 1.2pt solid #1e293b; }
  .kop-sekolah { font-size: 13pt; font-weight: 700; color: #0f172a; }
  .kop-judul { font-size: 10.5pt; color: #475569; margin-top: 1mm; }
  .kop-meta { font-size: 10.5pt; color: #475569; }
  /* top: 0 (BUKAN negatif): kotak yang keluar dari area cetak dipotong Chrome sehingga border atasnya hilang. */
  .paraf {
    position: absolute; right: 0; top: 0; width: 36mm; height: 17.5mm;
    border: .35mm solid #94a3b8; text-align: center; font-size: 9.5pt; color: #64748b; background: #fff;
  }
  .paraf span { display: block; border-bottom: .35mm solid #cbd5e1; padding: .6mm 0; }

  .identitas { margin-top: 3mm; font-size: 11.5pt; }
  .identitas .nis { margin-left: 8mm; }

  .kartu-baris { display: flex; gap: 2.5mm; margin-top: 2.5mm; align-items: stretch; }
  .kartu {
    flex: 1 1 0; border: .3mm solid #cbd5e1; border-radius: 2mm; padding: 1.8mm 2.6mm;
    display: flex; flex-direction: column; justify-content: center; min-width: 0;
  }
  .kartu .k { font-size: 9.5pt; color: #64748b; }
  .kartu .v { font-size: 12pt; font-weight: 700; color: #0f172a; }
  .kartu .v.ok { color: #15803d; }
  .kartu .v.tdk { color: #b91c1c; }
  .kartu.nilai {
    flex: 0 0 26mm; align-items: center; text-align: center; border: .7mm solid #0f172a; border-radius: 2.5mm;
  }
  .kartu.nilai .k { font-size: 10pt; font-weight: 700; color: #0f172a; }
  .kartu.nilai .v { font-size: 25pt; line-height: 1.05; }

  .judul-rincian { margin: 4mm 0 0; font-size: 11pt; font-weight: 700; color: #0f172a; }
  .sub { margin: 2.2mm 0 1mm; font-size: 11pt; font-weight: 700; color: #0f172a; break-after: avoid; page-break-after: avoid; }
  .tp-judul { margin-top: 3mm; }

  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 1mm; }
  table.grid th {
    background: #eef1f5; color: #334155; font-size: 10pt; font-weight: 600; text-align: left;
    padding: 1.2mm 1mm; vertical-align: bottom; border-bottom: .3mm solid #cbd5e1; line-height: 1.2;
  }
  table.grid td { padding: 1.3mm 1.6mm; vertical-align: top; font-size: 11pt; overflow-wrap: anywhere; }
  table.grid td.c, table.grid th.c { text-align: center; }
  table.grid th { overflow-wrap: normal; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }

  /* Objektif dua kolom */
  table.obj th, table.obj td { text-align: center; }
  table.obj th:nth-child(1), table.obj th:nth-child(8) { text-align: left; }
  table.obj td { border-bottom: .2mm solid #e2e8f0; padding: .8mm 1mm; font-size: 10.5pt; }
  table.obj th.gap, table.obj td.gap { background: #fff; border: 0; padding: 0; }
  table.obj col.o-no { width: 4%; } table.obj col.o-jwb { width: 9%; } table.obj col.o-kunci { width: 9%; }
  table.obj col.o-skor { width: 8%; } table.obj col.o-hasil { width: 9%; } table.obj col.o-rata { width: 10%; }
  table.obj col.o-gap { width: 2%; }
  table.obj th { font-size: 9pt; }
  table.obj td.no { text-align: left; }

  /* Rincian objektif */
  table.rin col.r-no { width: 6%; } table.rin col.r-jenis { width: 16%; } table.rin col.r-isi { width: 78%; }
  table.rin td { border-bottom: .2mm solid #e2e8f0; }

  /* Isian & uraian */
  table.isi col.i-no { width: 4.5%; } table.isi col.i-tipe { width: 8%; } table.isi col.i-jwb { width: 30%; }
  table.isi col.i-kunci { width: 32%; } table.isi col.i-skor { width: 7.5%; } table.isi col.i-hasil { width: 8.5%; }
  table.isi col.i-rata { width: 9.5%; }
  table.isi th { font-size: 9pt; }
  table.isi td { font-size: 10.5pt; padding: 1mm 1.3mm; line-height: 1.25; }
  table.isi td.jwb { font-size: 10.5pt; }
  table.isi td.no, table.obj td.no { text-align: left; }
  table.isi tbody.butir { break-inside: avoid; page-break-inside: avoid; }
  table.isi tbody.butir > tr:first-child td { padding-top: 1.4mm; border-top: .2mm solid #e2e8f0; }
  table.isi tbody.butir > tr:first-child { break-after: avoid; page-break-after: avoid; }
  table.isi tbody.butir:first-of-type > tr:first-child td { border-top: 0; }
  .pedoman { font-size: 10pt; line-height: 1.25; color: #475569; }
  .cat { font-size: 10pt; font-style: italic; color: #334155; }
  table.isi tr.trcat td { padding-top: 0; padding-bottom: 1.2mm; }
  table.rin .cat { margin-top: 1mm; }

  /* Capaian TP */
  table.tp col.t-tp { width: 10%; } table.tp col.t-desc { width: 64%; } table.tp col.t-pct { width: 13%; }
  table.tp td { border-bottom: .2mm solid #e2e8f0; }
  .catatan-tp { margin: 1mm 0 0; font-size: 10pt; color: #92400e; }

  .st-benar { color: #15803d; }
  .st-salah { color: #b91c1c; }
  .st-kurang { color: #a16207; }
  .st-manual, .st-kosong { color: #a16207; }

  .kaki { margin: 3mm 0 0; padding-top: 1.2mm; border-top: .2mm solid #e2e8f0; font-size: 9pt; color: #94a3b8; }

  @media print {
    body { background: #fff; }
    .no-print { display: none !important; }
    .lembar { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  }
`

/** Rangkai halaman jendela cetak (bilah pratinjau + lembar). Judul = nama berkas PDF bawaan. */
function dokumenCetak(args: { judulBerkas: string; subjudul: string; lembar: string[] }): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(args.judulBerkas)}</title>
<style>${CSS_ANALISIS}</style>
</head>
<body>
<div class="no-print bar">
  <div>
    <strong>Pratinjau analisis hasil kuis</strong>
    <span>${esc(args.subjudul)}</span>
  </div>
  <button type="button" onclick="window.print()">Cetak / Simpan PDF</button>
</div>
<p class="no-print petunjuk">Pilih tujuan <b>Simpan sebagai PDF</b>, kertas <b>A4</b>, skala <b>100%</b>, aktifkan <b>Grafik latar belakang</b>. Nama berkas PDF sudah terisi otomatis.</p>
${args.lembar.join('\n')}
</body>
</html>`
}

function tulisPesan(win: Window, pesan: string) {
  win.document.open()
  win.document.write(
    `<!DOCTYPE html><meta charset="utf-8"><title>Analisis</title><body style="font:14px system-ui,sans-serif;padding:24px;color:#334155">${esc(pesan)}</body>`,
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

async function petaTpAman(kuis: KuisLms, opsi: OpsiExportAnalisis | undefined): Promise<PetaTpSoal> {
  if (opsi?.petaTpSoal) return opsi.petaTpSoal
  try {
    return await muatPetaTpSoal(kuis)
  } catch (e) {
    console.warn('exportAnalisisKuis: peta TP butir tidak dapat dimuat', e)
    return {}
  }
}

/**
 * Buka pratinjau PDF analisis SATU siswa.
 * @param win jendela yang dibuka sinkron di handler klik: `window.open('about:blank', '_blank')`.
 */
export async function cetakAnalisisSiswaPdf(
  win: Window | null,
  input: {
    kuis: KuisLms
    jawaban: JawabanKuis
    semuaJawaban: JawabanKuis[]
    opsi?: OpsiExportAnalisis
  },
): Promise<void> {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan analisis…')
  const petaTpSoal = await petaTpAman(input.kuis, input.opsi)
  const data = bangunAnalisisSiswa(input.kuis, input.jawaban, input.semuaJawaban, {
    ...input.opsi,
    petaTpSoal,
  })
  const judulBerkas = bersihNamaBerkas(
    `Analisis ${data.siswaNama || 'siswa'} - ${data.mapel} ${data.kelas}`.trim(),
  )
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas,
      subjudul: `${data.siswaNama} · ${data.mapel} ${data.kelas}`.trim(),
      lembar: [htmlAnalisisSiswa(data)],
    }),
  )
}

/**
 * Buka pratinjau PDF analisis SEMUA siswa (satu PDF, ganti halaman per siswa, urut nama).
 * Siswa tanpa jawaban dilewati. Peringkat/rata-rata dihitung dari seluruh jawaban yang dimuat.
 */
export async function cetakAnalisisKelasPdf(
  win: Window | null,
  input: {
    kuis: KuisLms
    jawabanList: JawabanKuis[]
    opsi?: OpsiExportAnalisis
  },
): Promise<{ jumlahSiswa: number }> {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan analisis kelas…')
  const petaTpSoal = await petaTpAman(input.kuis, input.opsi)
  const urut = ringkasPerSiswa(input.jawabanList).sort((a, b) =>
    (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id'),
  )
  const lembar = urut.map((j) =>
    htmlAnalisisSiswa(
      bangunAnalisisSiswa(input.kuis, j, input.jawabanList, { ...input.opsi, petaTpSoal }),
    ),
  )
  const judulBerkas = bersihNamaBerkas(
    `Analisis kelas ${input.kuis.kelas || ''} - ${input.kuis.mapel || ''} - ${input.kuis.judul || 'kuis'}`,
  )
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas,
      subjudul: `${input.kuis.judul || 'Kuis'} · ${input.kuis.mapel} ${input.kuis.kelas} · ${urut.length} siswa`,
      lembar,
    }),
  )
  return { jumlahSiswa: urut.length }
}
