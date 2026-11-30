/**
 * Ekspor analisis hasil kuis per siswa (Word-compatible .doc via HTML).
 * Layout mengikuti template «Analisis ujian» SD Muhammadiyah 01 Kukusan:
 * kop sekolah, identitas, kartu ringkas (nilai/skor/peringkat/status/manual),
 * rincian PG + isian/uraian (salah/kurang tepat di atas), capaian per TP.
 *
 * Tidak menambah dependency. Dipakai dari HasilKuisPanel (hasil offline & online).
 */
import type { KuisLms, SoalKuis, JenisPenilaianKuis } from '../types/kuis'
import type { TipeSoal } from '../types/soal'
import { teksPolos } from './html'
import {
  agregatPerSoal,
  ringkasPerSiswa,
  skorKe100,
  type JawabanKuis,
} from './jawabanKuis'
import { urutanCetakSoal } from './urutanCetakSoal'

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
   * dibuat untuk isian/uraian yang salah atau kurang tepat.
   */
  catatanPerSoal?: Record<string, string>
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
  /** Huruf opsi (A/B/C/…) untuk PG/PGK; kosong selain itu. */
  jawabHuruf: string
  kunciHuruf: string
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
  barisPg: BarisSoalAnalisis[]
  barisIsianUraian: BarisSoalAnalisis[]
  capaianTp: CapaianTpAnalisis[]
  percobaan: number
  sumber?: string
}

const HURUF = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'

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

/** Indeks opsi → huruf A, B, C… (hanya PG / PGK). */
function hurufOpsi(soal: SoalKuis, opsiId: string | undefined | null): string {
  if (!opsiId) return ''
  if (soal.tipe !== 'pg' && soal.tipe !== 'pgk') return ''
  const opsi = soal.opsi
  if (!opsi?.length) return ''
  const i = opsi.findIndex((o) => o.id === opsiId)
  return i >= 0 ? HURUF[i] ?? String(i + 1) : ''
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
  if (soal.tipe === 'bs' && jawab && typeof jawab === 'object') {
    const j = jawab as Record<string, boolean>
    return (soal.pernyataan ?? [])
      .map(
        (p) =>
          `${teksPolos(p.teks).slice(0, 40)}… → ${
            j[p.id] === true ? 'B' : j[p.id] === false ? 'S' : '?'
          }`,
      )
      .join(' | ')
  }
  if (soal.tipe === 'jodoh' && jawab && typeof jawab === 'object') {
    return Object.entries(jawab as Record<string, string>)
      .map(([a, b]) => `${a}→${b}`)
      .join(', ')
  }
  return JSON.stringify(jawab)
}

export function teksKunciAnalisis(soal: SoalKuis): string {
  if (soal.tipe === 'pg') {
    return soal.opsi?.find((o) => o.id === soal.kunci)?.teks ?? String(soal.kunci ?? '')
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
    return soal.kunciJawaban
      ? teksPolos(soal.kunciJawaban).slice(0, 280)
      : '(pedoman di kunci jawaban soal)'
  }
  if (soal.tipe === 'bs') {
    return (soal.pernyataan ?? [])
      .map((p) => `${teksPolos(p.teks).slice(0, 30)}… → ${p.benar ? 'B' : 'S'}`)
      .join(' | ')
  }
  return '—'
}

function hurufJawab(soal: SoalKuis, jawab: unknown): string {
  if (soal.tipe === 'pg') return hurufOpsi(soal, typeof jawab === 'string' ? jawab : null)
  if (soal.tipe === 'pgk') {
    const ids = Array.isArray(jawab) ? jawab : []
    return ids.map((id) => hurufOpsi(soal, String(id))).filter(Boolean).join('')
  }
  return ''
}

function hurufKunci(soal: SoalKuis): string {
  if (soal.tipe === 'pg') return hurufOpsi(soal, soal.kunci)
  if (soal.tipe === 'pgk') {
    return (soal.kunci || []).map((id) => hurufOpsi(soal, id)).filter(Boolean).join('')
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
  if (skor <= 0) return 'Salah'
  return 'Kurang tepat'
}

function catatanOtomatis(
  soal: SoalKuis,
  status: StatusHasilSoal,
  jawabTeks: string,
  kunciTeks: string,
  skor: number,
  skorMaks: number,
): string {
  if (status === 'Benar') {
    if (soal.tipe === 'isian' || soal.tipe === 'uraian') {
      return `Jawaban sesuai kunci${soal.tipe === 'isian' ? ` «${kunciTeks}»` : ''}.`
    }
    return ''
  }
  if (status === 'Kosong') return 'Siswa tidak menjawab.'
  if (status === 'Perlu dinilai') return 'Belum dinilai manual.'
  if (soal.tipe === 'isian') {
    return `Jawaban «${jawabTeks}» tidak sesuai dengan kunci yang menyebut ${kunciTeks}.`
  }
  if (soal.tipe === 'uraian') {
    if (status === 'Salah') {
      return 'Jawaban tidak memenuhi poin penskoran pada kunci/pedoman.'
    }
    return `Siswa mendapat ${skor} dari ${skorMaks} poin — jawaban belum lengkap atau kurang tepat untuk semua poin.`
  }
  if (status === 'Salah') {
    return `Jawaban siswa tidak sesuai kunci.`
  }
  return `Skor ${skor}/${skorMaks} — kurang tepat.`
}

/**
 * Susun data analisis satu siswa dari jawaban + daftar jawaban kelas (untuk rata-rata & peringkat).
 * `semuaJawaban` sebaiknya sudah di-ringkas per siswa (ringkasPerSiswa) agar peringkat akurat.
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
    opsi.judulDokumen?.trim() ||
    `${judulUtama(kuis.jenisPenilaian, semester)} ${tahun}`

  const ringkas = ringkasPerSiswa(semuaJawaban)
  const sorted = [...ringkas].sort((a, b) => {
    const pa = skorKe100(a.skorOtomatis, a.totalPoin || 1)
    const pb = skorKe100(b.skorOtomatis, b.totalPoin || 1)
    if (pb !== pa) return pb - pa
    return (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id')
  })
  const totalSiswa = sorted.length
  let peringkat = sorted.findIndex(
    (j) =>
      j.id === jawaban.id ||
      (j.siswaId && jawaban.siswaId && j.siswaId === jawaban.siswaId),
  )
  if (peringkat < 0) peringkat = totalSiswa
  else peringkat += 1

  const nilai100 = skorKe100(jawaban.skorOtomatis, jawaban.totalPoin || 1)
  const statusTuntas = nilai100 >= kkm ? 'Tuntas' : 'Belum tuntas'

  const soalCetak = urutanCetakSoal(soalList)
  const soalIds = soalList.map((s) => s.id)
  const agregat = agregatPerSoal(ringkas, soalIds)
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
    const rataKelas = agregat[s.id]?.rataSkor ?? 0
    const catatan =
      catatanMap[s.id]?.trim() ||
      catatanOtomatis(s, status, jawabTeks, kunciTeks, skor, skorMaks)
    return {
      no,
      soalId: s.id,
      tipe: s.tipe,
      jawabTeks,
      kunciTeks,
      skor,
      skorMaks,
      status,
      rataKelas,
      catatan,
      jawabHuruf: hurufJawab(s, jawabRaw),
      kunciHuruf: hurufKunci(s),
    }
  })

  const isObjektif = (t: TipeSoal) => t === 'pg' || t === 'pgk' || t === 'bs' || t === 'jodoh'
  const barisPg = barisSemua.filter((b) => isObjektif(b.tipe))
  const barisIsianUraian = barisSemua.filter((b) => b.tipe === 'isian' || b.tipe === 'uraian')

  // Urutkan: salah / kurang tepat / perlu dinilai dulu, lalu benar (sesuai template «di atas»)
  const urutPrioritas = (b: BarisSoalAnalisis) => {
    if (b.status === 'Salah' || b.status === 'Kurang tepat' || b.status === 'Perlu dinilai') return 0
    if (b.status === 'Kosong') return 1
    return 2
  }
  barisPg.sort((a, b) => urutPrioritas(a) - urutPrioritas(b) || a.no - b.no)
  barisIsianUraian.sort((a, b) => urutPrioritas(a) - urutPrioritas(b) || a.no - b.no)

  const perluManual = barisSemua.filter(
    (b) => b.status === 'Perlu dinilai' || (b.status === 'Kurang tepat' && (b.tipe === 'uraian' || b.tipe === 'isian')),
  ).length
  // Hitung «perlu dicek manual» = butuhManual belum penuh atau uraian partial — pakai detail
  const perluCek = (jawaban.detail ?? []).filter((d) => d.butuhManual).length

  const capaianTp: CapaianTpAnalisis[] = []
  const tpIds = kuis.tpIds ?? []
  const tpNama = kuis.tpNamaList ?? []
  if (tpIds.length === 0 && tpNama.length === 0) {
    capaianTp.push({
      label: 'Keseluruhan',
      deskripsi: kuis.judul || 'Capaian kuis',
      persenSiswa: nilai100,
      persenKelas:
        totalSiswa > 0
          ? Math.round(
              (sorted.reduce((s, j) => s + skorKe100(j.skorOtomatis, j.totalPoin || 1), 0) /
                totalSiswa) *
                10,
            ) / 10
          : null,
    })
  } else {
    const rataKelas =
      totalSiswa > 0
        ? Math.round(
            (sorted.reduce((s, j) => s + skorKe100(j.skorOtomatis, j.totalPoin || 1), 0) /
              totalSiswa) *
              10,
          ) / 10
        : null
    const n = Math.max(tpIds.length, tpNama.length, 1)
    for (let i = 0; i < n; i++) {
      capaianTp.push({
        label: `TP ${i + 1}`,
        deskripsi: tpNama[i] || tpIds[i] || `Tujuan pembelajaran ${i + 1}`,
        // Tanpa pemetaan soal→TP di snapshot, capaian = skor keseluruhan (jujur untuk 1 TP).
        persenSiswa: nilai100,
        persenKelas: rataKelas,
      })
    }
  }

  return {
    sekolah: 'SD Muhammadiyah 01 Kukusan',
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
    perluManual: perluCek || perluManual,
    totalSoal: soalList.length,
    barisPg,
    barisIsianUraian,
    capaianTp,
    percobaan: jawaban.percobaan || 1,
    sumber: jawaban.sumber,
  }
}

function kelasStatus(status: StatusHasilSoal): string {
  if (status === 'Benar') return 'benar'
  if (status === 'Salah') return 'salah'
  if (status === 'Kurang tepat') return 'kurang'
  if (status === 'Perlu dinilai') return 'manual'
  return 'kosong'
}

function fmtAngka(n: number, digit = 1): string {
  if (Number.isInteger(n)) return String(n)
  return n.toLocaleString('id-ID', { maximumFractionDigits: digit })
}

/**
 * HTML badan laporan (satu siswa) — siap disematkan ke template Word.
 */
export function htmlAnalisisSiswa(d: AnalisisSiswaDokumen): string {
  const kartu = (
    label: string,
    value: string,
    sub?: string,
  ) => `<td class="kartu">
  <div class="kartu-label">${esc(label)}</div>
  <div class="kartu-nilai">${esc(value)}</div>
  ${sub ? `<div class="kartu-sub">${esc(sub)}</div>` : ''}
</td>`

  const barisPgHtml = d.barisPg
    .map((b) => {
      const jawab = b.jawabHuruf || b.jawabTeks
      const kunci = b.kunciHuruf || b.kunciTeks
      return `<tr class="${kelasStatus(b.status)}">
  <td class="c">${b.no}</td>
  <td class="c">${esc(jawab)}</td>
  <td class="c">${esc(kunci)}</td>
  <td class="c">${fmtAngka(b.skor)} / ${fmtAngka(b.skorMaks)}</td>
  <td class="c status-${kelasStatus(b.status)}">${esc(b.status)}</td>
  <td class="c">${fmtAngka(b.rataKelas)}</td>
</tr>`
    })
    .join('')

  const barisIsianHtml = d.barisIsianUraian
    .map((b) => {
      const catatan =
        b.catatan && (b.status !== 'Benar' || b.tipe === 'isian' || b.tipe === 'uraian')
          ? `<div class="catatan"><b>Catatan:</b> ${esc(b.catatan)}</div>`
          : ''
      return `<tr class="${kelasStatus(b.status)}">
  <td class="c">${b.no}</td>
  <td>${esc(b.tipe === 'isian' ? 'Isian' : 'Uraian')}</td>
  <td>${esc(b.jawabTeks)}</td>
  <td>${esc(b.kunciTeks)}</td>
  <td class="c">${fmtAngka(b.skor)} / ${fmtAngka(b.skorMaks)}</td>
  <td class="c status-${kelasStatus(b.status)}">${esc(b.status)}</td>
  <td class="c">${fmtAngka(b.rataKelas)}</td>
</tr>
${
  catatan
    ? `<tr class="catatan-row"><td></td><td colspan="6">${catatan}</td></tr>`
    : ''
}`
    })
    .join('')

  const tpHtml = d.capaianTp
    .map(
      (t) => `<tr>
  <td>${esc(t.label)}</td>
  <td>${esc(t.deskripsi)}</td>
  <td class="c">${t.persenSiswa == null ? '—' : fmtAngka(t.persenSiswa) + '%'}</td>
  <td class="c">${t.persenKelas == null ? '—' : fmtAngka(t.persenKelas) + '%'}</td>
</tr>`,
    )
    .join('')

  return `
<div class="kop">
  <div class="kop-sekolah">${esc(d.sekolah)}</div>
  <div class="kop-judul">${esc(d.judulAsesmen)}</div>
  <div class="kop-meta">${esc(d.mapel)} · Kelas ${esc(d.kelas)}</div>
</div>

<table class="identitas" cellspacing="0" cellpadding="0">
  <tr>
    <td><b>Nama:</b> ${esc(d.siswaNama)}</td>
    <td><b>NIS:</b> ${esc(d.nis || '—')}</td>
    <td class="paraf">Paraf Guru</td>
  </tr>
</table>

<table class="kartu-tbl" cellspacing="0" cellpadding="0">
  <tr>
    ${kartu('Nilai', fmtAngka(d.nilai100))}
    ${kartu('Skor', `${fmtAngka(d.skor)} dari ${fmtAngka(d.totalPoin)}`)}
    ${kartu('Peringkat', `${d.peringkat} dari ${d.totalSiswa}`)}
    ${kartu('Status', d.statusTuntas)}
    ${kartu('Perlu dicek manual', `${d.perluManual} dari ${d.totalSoal} soal`)}
  </tr>
</table>

<p class="section-judul">Rincian per soal <span class="hint">(salah dan kurang tepat di atas)</span></p>

${
  d.barisPg.length
    ? `<p class="sub-judul">Pilihan ganda / objektif</p>
<table class="grid">
  <thead>
    <tr>
      <th>No</th><th>Jawab</th><th>Kunci</th><th>Skor</th><th>Hasil</th><th>Rata-rata kelas</th>
    </tr>
  </thead>
  <tbody>
    ${barisPgHtml}
  </tbody>
</table>`
    : ''
}

${
  d.barisIsianUraian.length
    ? `<p class="sub-judul">Isian dan uraian</p>
<table class="grid">
  <thead>
    <tr>
      <th>No</th><th>Tipe</th><th>Jawaban siswa</th><th>Kunci</th><th>Skor</th><th>Status</th><th>Rata-rata kelas</th>
    </tr>
  </thead>
  <tbody>
    ${barisIsianHtml}
  </tbody>
</table>`
    : ''
}

<p class="section-judul">Capaian per tujuan pembelajaran</p>
<table class="grid">
  <thead>
    <tr>
      <th>TP</th><th>Deskripsi</th><th>Siswa</th><th>Kelas</th>
    </tr>
  </thead>
  <tbody>
    ${tpHtml}
  </tbody>
</table>

<p class="footer-meta">Percobaan #${d.percobaan}${d.sumber ? ` · sumber: ${esc(d.sumber)}` : ''} · diekspor dari LMS SDM 01 Kukusan</p>
`
}

const CSS_ANALISIS = `
  body { font-family: Calibri, Arial, sans-serif; font-size: 10.5pt; color: #111; line-height: 1.35; margin: 12mm 14mm; }
  .kop { text-align: center; margin-bottom: 10px; border-bottom: 2px solid #282768; padding-bottom: 8px; }
  .kop-sekolah { font-size: 14pt; font-weight: 700; color: #282768; }
  .kop-judul { font-size: 12pt; font-weight: 700; margin-top: 2px; }
  .kop-meta { font-size: 10pt; color: #475569; margin-top: 2px; }
  .identitas { width: 100%; margin: 8px 0 10px; }
  .identitas td { padding: 2px 6px 2px 0; vertical-align: middle; }
  .paraf { text-align: right; border: 1px solid #94a3b8; width: 90px; height: 36px; color: #64748b; font-size: 9pt; text-align: center; }
  .kartu-tbl { width: 100%; border-collapse: separate; border-spacing: 6px 0; margin: 6px 0 12px; }
  .kartu { border: 1px solid #c7d2fe; background: #f5f3ff; border-radius: 6px; padding: 6px 8px; text-align: center; vertical-align: top; width: 20%; }
  .kartu-label { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.04em; color: #4338ca; font-weight: 600; }
  .kartu-nilai { font-size: 13pt; font-weight: 700; color: #1e1b4b; margin-top: 2px; }
  .kartu-sub { font-size: 8pt; color: #64748b; }
  .section-judul { font-size: 11pt; font-weight: 700; color: #282768; margin: 14px 0 6px; }
  .sub-judul { font-size: 10pt; font-weight: 700; margin: 10px 0 4px; }
  .hint { font-weight: 400; color: #64748b; font-size: 9pt; }
  table.grid { border-collapse: collapse; width: 100%; margin: 4px 0 10px; }
  table.grid th, table.grid td { border: 1px solid #cbd5e1; padding: 4px 6px; vertical-align: top; }
  table.grid th { background: #eef2ff; text-align: left; font-size: 9pt; color: #312e81; }
  table.grid td.c { text-align: center; white-space: nowrap; }
  tr.salah td, tr.kurang td { background: #fff7ed; }
  tr.benar td { background: #f0fdf4; }
  tr.manual td { background: #fffbeb; }
  .status-salah { color: #b91c1c; font-weight: 700; }
  .status-kurang { color: #c2410c; font-weight: 700; }
  .status-benar { color: #15803d; font-weight: 700; }
  .status-manual { color: #a16207; font-weight: 700; }
  .catatan { font-size: 9pt; color: #475569; margin: 2px 0 4px; }
  tr.catatan-row td { border-top: none; background: #f8fafc; padding-top: 0; }
  .footer-meta { font-size: 8pt; color: #94a3b8; margin-top: 16px; border-top: 1px solid #e2e8f0; padding-top: 6px; }
`

/** Unduh satu laporan analisis siswa sebagai .doc (HTML Word). */
export function unduhAnalisisSiswaDoc(opts: {
  data: AnalisisSiswaDokumen
  namaFile?: string
}) {
  const d = opts.data
  const aman = (opts.namaFile || `analisis-${d.siswaNama || 'siswa'}-${d.kelas || ''}`)
    .replace(/[^\w.\-()\s\u00C0-\u024F]+/g, '_')
    .slice(0, 90)
  const judul = `Analisis · ${d.siswaNama} · ${d.mapel} ${d.kelas}`
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:w="urn:schemas-microsoft-com:office:word"
 xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(judul)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
<style>${CSS_ANALISIS}</style>
</head>
<body>
${htmlAnalisisSiswa(d)}
</body>
</html>`
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = aman.endsWith('.doc') ? aman : `${aman}.doc`
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Unduh laporan semua siswa (satu file .doc berhalaman, page-break antar siswa).
 * Urut nama. Lewati siswa tanpa jawaban.
 */
export function unduhAnalisisKelasDoc(opts: {
  kuis: KuisLms
  jawabanList: JawabanKuis[]
  opsi?: OpsiExportAnalisis
  namaFile?: string
}) {
  const ringkas = ringkasPerSiswa(opts.jawabanList)
  const sorted = [...ringkas].sort((a, b) =>
    (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id'),
  )
  const bagian = sorted.map((j, i) => {
    const data = bangunAnalisisSiswa(opts.kuis, j, opts.jawabanList, opts.opsi)
    const breakCss = i > 0 ? 'page-break-before: always;' : ''
    return `<div style="${breakCss}">${htmlAnalisisSiswa(data)}</div>`
  })
  const aman = (
    opts.namaFile ||
    `analisis-kelas-${opts.kuis.kelas || ''}-${opts.kuis.mapel || ''}-${opts.kuis.judul || 'kuis'}`
  )
    .replace(/[^\w.\-()\s\u00C0-\u024F]+/g, '_')
    .slice(0, 90)
  const judul = `Analisis kelas · ${opts.kuis.mapel} ${opts.kuis.kelas}`
  const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:w="urn:schemas-microsoft-com:office:word"
 xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta charset="utf-8">
<title>${esc(judul)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
<style>${CSS_ANALISIS}</style>
</head>
<body>
${bagian.join('\n')}
</body>
</html>`
  const blob = new Blob(['\ufeff', html], { type: 'application/msword' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = aman.endsWith('.doc') ? aman : `${aman}.doc`
  a.click()
  URL.revokeObjectURL(url)
}
