/**
 * Ekspor analisis hasil kuis per siswa (Word-compatible .doc via HTML).
 * Layout padat (target 1–2 halaman A4). Jodoh/BS terbaca manusia;
 * catatan isian/uraian ramah siswa (AI bila ada). Dipakai HasilKuisPanel.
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
    const labelB = soal.labelBenar?.trim() || 'B'
    const labelS = soal.labelSalah?.trim() || 'S'
    return (soal.pernyataan ?? [])
      .map((p, i) => {
        const v = j[p.id]
        const ans = v === true ? labelB : v === false ? labelS : '?'
        const cup = potongKata(teksPolos(p.teks), 36)
        return `(${i + 1}) ${cup}: ${ans}`
      })
      .join('; ')
  }
  if (soal.tipe === 'jodoh' && jawab && typeof jawab === 'object') {
    const j = jawab as Record<string, string>
    const pasangan = soal.pasangan ?? []
    return pasangan
      .map((p, i) => {
        const pilih = pasangan.find((x) => x.id === j[p.id])
        const kanan = pilih ? potongKata(teksPolos(pilih.kanan), 40) : j[p.id] ? '(tidak cocok)' : '(kosong)'
        return `(${i + 1}) ${potongKata(teksPolos(p.kiri), 36)} → ${kanan}`
      })
      .join('; ')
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
      ? potongKata(teksPolos(soal.kunciJawaban), 220)
      : '(pedoman penskoran)'
  }
  if (soal.tipe === 'bs') {
    const labelB = soal.labelBenar?.trim() || 'B'
    const labelS = soal.labelSalah?.trim() || 'S'
    return (soal.pernyataan ?? [])
      .map((p, i) => `(${i + 1}) ${p.benar ? labelB : labelS}`)
      .join('; ')
  }
  if (soal.tipe === 'jodoh') {
    const pasangan = soal.pasangan ?? []
    return pasangan
      .map((p, i) => `(${i + 1}) ${potongKata(teksPolos(p.kiri), 28)} → ${potongKata(teksPolos(p.kanan), 28)}`)
      .join('; ')
  }
  return '—'
}

/** Cuplikan teks untuk tabel padat (bukan potong di tengah kata bila memungkinkan). */
function potongKata(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.5 ? slice.slice(0, sp) : slice) + '…'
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

/**
 * Catatan untuk siswa (bukan jargon guru). Dipakai bila tidak ada catatan AI.
 * Bahasa singkat, menjelaskan mengapa skor demikian + apa yang diharapkan.
 */
function catatanUntukSiswa(
  soal: SoalKuis,
  status: StatusHasilSoal,
  jawabTeks: string,
  kunciTeks: string,
  skor: number,
  skorMaks: number,
): string {
  if (status === 'Benar') return ''
  if (status === 'Kosong') {
    return 'Soal ini belum diisi. Isilah sesuai perintah soal agar mendapat skor.'
  }
  if (status === 'Perlu dinilai') {
    return 'Jawaban sudah masuk dan menunggu penilaian guru.'
  }
  if (soal.tipe === 'isian') {
    if (status === 'Salah') {
      return (
        `Jawabanmu «${potongKata(jawabTeks, 60)}» belum tepat. ` +
        `Yang diharapkan: ${potongKata(kunciTeks, 80)}.`
      )
    }
    return (
      `Jawabanmu mendekati, tapi belum sepenuhnya sesuai. ` +
      `Skor ${fmtSkorCatatan(skor)} dari ${fmtSkorCatatan(skorMaks)}. Yang diharapkan: ${potongKata(kunciTeks, 80)}.`
    )
  }
  if (soal.tipe === 'uraian') {
    if (status === 'Salah') {
      return (
        `Jawaban belum memenuhi poin penilaian. ` +
        `Perhatikan: ${potongKata(kunciTeks, 120)}.`
      )
    }
    // Kurang tepat
    return (
      `Sudah ada bagian yang benar (skor ${fmtSkorCatatan(skor)} dari ${fmtSkorCatatan(skorMaks)}), ` +
      `tapi belum lengkap. Lengkapi sesuai pedoman: ${potongKata(kunciTeks, 120)}.`
    )
  }
  if (soal.tipe === 'bs' || soal.tipe === 'jodoh') {
    if (status === 'Salah') {
      return `Beberapa pasangan/pernyataan belum tepat. Skor 0 dari ${fmtSkorCatatan(skorMaks)}. Cermati kunci.`
    }
    return (
      `Sebagian sudah benar (skor ${fmtSkorCatatan(skor)} dari ${fmtSkorCatatan(skorMaks)}). ` +
      `Periksa lagi pernyataan atau pasangan yang salah.`
    )
  }
  if (status === 'Salah') {
    return `Jawaban belum sesuai kunci (skor 0 dari ${fmtSkorCatatan(skorMaks)}).`
  }
  return `Skor ${fmtSkorCatatan(skor)} dari ${fmtSkorCatatan(skorMaks)} — masih ada bagian yang kurang tepat.`
}

function fmtSkorCatatan(n: number): string {
  if (Number.isInteger(n)) return String(n)
  return n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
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
      catatanUntukSiswa(s, status, jawabTeks, kunciTeks, skor, skorMaks)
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
 * HTML badan laporan (satu siswa) — padat agar ideal 1–2 halaman A4.
 * Objektif yang benar diringkas; rinci hanya salah/kurang tepat/kosong.
 * Catatan isian/uraian hanya pada butir yang belum penuh skor, bahasa untuk siswa.
 */
export function htmlAnalisisSiswa(d: AnalisisSiswaDokumen): string {
  const objektifSalah = d.barisPg.filter((b) => b.status !== 'Benar')
  const objektifBenar = d.barisPg.filter((b) => b.status === 'Benar')
  const isianPerlu = d.barisIsianUraian.filter((b) => b.status !== 'Benar')
  const isianBenar = d.barisIsianUraian.filter((b) => b.status === 'Benar')

  const ringkasObjektif =
    d.barisPg.length === 0
      ? ''
      : `Objektif: benar ${objektifBenar.length}/${d.barisPg.length}` +
        (objektifSalah.length
          ? ` · perlu ditinjau ${objektifSalah.length}`
          : ' · semua benar')

  const ringkasIsian =
    d.barisIsianUraian.length === 0
      ? ''
      : `Isian/uraian: benar ${isianBenar.length}/${d.barisIsianUraian.length}` +
        (isianPerlu.length ? ` · perlu ditinjau ${isianPerlu.length}` : '')

  const nomorBenarObj = ringkasNomor(objektifBenar.map((b) => b.no))

  const barisObjHtml = objektifSalah
    .map((b) => {
      const jawab = b.jawabHuruf || potongTampil(b.jawabTeks, 90)
      const kunci = b.kunciHuruf || potongTampil(b.kunciTeks, 90)
      const catatan =
        b.catatan && b.status !== 'Benar'
          ? `<div class="cat">${esc(b.catatan)}</div>`
          : ''
      return `<tr class="${kelasStatus(b.status)}">
  <td class="c">${b.no}</td>
  <td>${esc(jawab)}${catatan}</td>
  <td>${esc(kunci)}</td>
  <td class="c">${fmtAngka(b.skor)}/${fmtAngka(b.skorMaks)}</td>
  <td class="c status-${kelasStatus(b.status)}">${esc(b.status)}</td>
</tr>`
    })
    .join('')

  const barisIsianHtml = [...isianPerlu, ...isianBenar]
    .map((b) => {
      const perluCatatan = b.status !== 'Benar' && !!b.catatan
      const jawab = potongTampil(b.jawabTeks, b.tipe === 'uraian' ? 280 : 100)
      const kunci = potongTampil(b.kunciTeks, b.tipe === 'uraian' ? 160 : 80)
      return `<tr class="${kelasStatus(b.status)}">
  <td class="c">${b.no}</td>
  <td class="c">${b.tipe === 'isian' ? 'Isian' : 'Uraian'}</td>
  <td>${esc(jawab)}${perluCatatan ? `<div class="cat">${esc(b.catatan)}</div>` : ''}</td>
  <td>${esc(kunci)}</td>
  <td class="c">${fmtAngka(b.skor)}/${fmtAngka(b.skorMaks)}</td>
  <td class="c status-${kelasStatus(b.status)}">${esc(b.status)}</td>
</tr>`
    })
    .join('')

  const tpHtml = d.capaianTp
    .map(
      (t) => `<tr>
  <td class="c">${esc(t.label)}</td>
  <td>${esc(potongTampil(t.deskripsi, 100))}</td>
  <td class="c">${t.persenSiswa == null ? '—' : fmtAngka(t.persenSiswa) + '%'}</td>
  <td class="c">${t.persenKelas == null ? '—' : fmtAngka(t.persenKelas) + '%'}</td>
</tr>`,
    )
    .join('')

  return `
<div class="kop">
  <div class="kop-sekolah">${esc(d.sekolah)}</div>
  <div class="kop-judul">${esc(d.judulAsesmen)}</div>
  <div class="kop-meta">${esc(d.mapel)} · Kelas ${esc(d.kelas)} · ${esc(d.tahunPelajaran)}</div>
</div>

<table class="meta-line" cellspacing="0" cellpadding="0">
  <tr>
    <td><b>${esc(d.siswaNama)}</b> · NIS ${esc(d.nis || '—')}</td>
    <td class="c"><b>Nilai ${fmtAngka(d.nilai100)}</b> · ${fmtAngka(d.skor)}/${fmtAngka(d.totalPoin)} poin · peringkat ${d.peringkat}/${d.totalSiswa} · ${esc(d.statusTuntas)}</td>
    <td class="paraf">Paraf</td>
  </tr>
</table>

<p class="ringkas">${esc(ringkasObjektif)}${ringkasObjektif && ringkasIsian ? ' · ' : ''}${esc(ringkasIsian)}${d.perluManual ? ` · manual ${d.perluManual}/${d.totalSoal}` : ''}</p>

${
  objektifSalah.length
    ? `<p class="sub">Objektif yang perlu ditinjau</p>
<table class="grid grid-obj">
  <colgroup>
    <col class="c-no" /><col class="c-jawab" /><col class="c-kunci" /><col class="c-skor" /><col class="c-hasil" />
  </colgroup>
  <thead><tr><th>No</th><th>Jawabanmu</th><th>Kunci</th><th>Skor</th><th>Hasil</th></tr></thead>
  <tbody>${barisObjHtml}</tbody>
</table>`
    : d.barisPg.length
      ? `<p class="ok-line">Semua soal objektif benar${nomorBenarObj ? ` (no. ${esc(nomorBenarObj)})` : ''}.</p>`
      : ''
}

${
  objektifBenar.length && objektifSalah.length
    ? `<p class="ok-line">Objektif benar: ${esc(nomorBenarObj || String(objektifBenar.length) + ' soal')}.</p>`
    : ''
}

${
  d.barisIsianUraian.length
    ? `<p class="sub">Isian &amp; uraian${isianPerlu.length ? ' — fokus pada yang belum penuh skor' : ''}</p>
<table class="grid">
  <colgroup>
    <col class="c-no" /><col class="c-tipe" /><col class="c-jawab" /><col class="c-kunci" /><col class="c-skor" /><col class="c-hasil" />
  </colgroup>
  <thead><tr><th>No</th><th>Tipe</th><th>Jawabanmu</th><th>Kunci / pedoman</th><th>Skor</th><th>Hasil</th></tr></thead>
  <tbody>${barisIsianHtml}</tbody>
</table>`
    : ''
}

${
  d.capaianTp.length
    ? `<p class="sub">Capaian tujuan pembelajaran</p>
<table class="grid grid-tp">
  <colgroup>
    <col class="c-tp" /><col class="c-desc" /><col class="c-pct" /><col class="c-pct" />
  </colgroup>
  <thead><tr><th>TP</th><th>Deskripsi</th><th>Siswa</th><th>Kelas</th></tr></thead>
  <tbody>${tpHtml}</tbody>
</table>`
    : ''
}

<p class="footer-meta">Percobaan #${d.percobaan}${d.sumber ? ` · ${esc(d.sumber)}` : ''} · LMS SDM 01 Kukusan</p>
`
}

/** Gabung nomor berurutan: 1,2,3,5 → «1–3, 5». */
function ringkasNomor(nums: number[]): string {
  if (!nums.length) return ''
  const a = [...nums].sort((x, y) => x - y)
  const parts: string[] = []
  let i = 0
  while (i < a.length) {
    let j = i
    while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++
    parts.push(i === j ? String(a[i]) : `${a[i]}–${a[j]}`)
    i = j + 1
  }
  return parts.join(', ')
}

function potongTampil(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  if (t.length <= maks) return t
  const slice = t.slice(0, maks - 1)
  const sp = slice.lastIndexOf(' ')
  return (sp > maks * 0.45 ? slice.slice(0, sp) : slice) + '…'
}

const CSS_ANALISIS = `
  /* Margin ketat + font min 11pt (judul 12pt) agar kolom jawaban lebar & hemat kertas */
  @page { size: A4; margin: 8mm 7mm; }
  body { font-family: Calibri, Arial, sans-serif; font-size: 11pt; color: #111; line-height: 1.25; margin: 4mm 5mm; }
  .kop { text-align: center; margin-bottom: 4px; border-bottom: 1.5px solid #282768; padding-bottom: 3px; }
  .kop-sekolah { font-size: 12pt; font-weight: 700; color: #282768; }
  .kop-judul { font-size: 12pt; font-weight: 700; margin-top: 1px; }
  .kop-meta { font-size: 11pt; color: #475569; }
  .meta-line { width: 100%; margin: 3px 0 2px; }
  .meta-line td { padding: 1px 3px 1px 0; vertical-align: middle; font-size: 11pt; }
  .paraf { border: 1px solid #94a3b8; width: 48px; height: 24px; color: #64748b; font-size: 9pt; text-align: center; }
  .ringkas { margin: 2px 0 4px; font-size: 11pt; color: #334155; }
  .sub { font-size: 11pt; font-weight: 700; color: #282768; margin: 6px 0 2px; }
  .ok-line { margin: 2px 0 3px; font-size: 11pt; color: #166534; }
  table.grid { border-collapse: collapse; width: 100%; margin: 0 0 5px; table-layout: fixed; }
  table.grid th, table.grid td { border: 1px solid #cbd5e1; padding: 2px 3px; vertical-align: top; font-size: 11pt; word-wrap: break-word; }
  table.grid th { background: #eef2ff; text-align: left; font-size: 11pt; color: #312e81; }
  table.grid td.c { text-align: center; white-space: nowrap; }
  /* Kolom sempit untuk No / skor / hasil → jawaban & kunci dapat lebar */
  table.grid col.c-no { width: 6%; }
  table.grid col.c-tipe { width: 9%; }
  table.grid col.c-skor { width: 9%; }
  table.grid col.c-hasil { width: 12%; }
  table.grid col.c-jawab { width: 40%; }
  table.grid col.c-kunci { width: 24%; }
  table.grid-obj col.c-jawab { width: 42%; }
  table.grid-obj col.c-kunci { width: 31%; }
  table.grid-tp col.c-tp { width: 10%; }
  table.grid-tp col.c-desc { width: 62%; }
  table.grid-tp col.c-pct { width: 14%; }
  tr.salah td, tr.kurang td { background: #fff7ed; }
  tr.benar td { background: #f0fdf4; }
  tr.manual td, tr.kosong td { background: #fffbeb; }
  .status-salah { color: #b91c1c; font-weight: 700; }
  .status-kurang { color: #c2410c; font-weight: 700; }
  .status-benar { color: #15803d; font-weight: 600; }
  .status-manual, .status-kosong { color: #a16207; font-weight: 600; }
  .cat { font-size: 11pt; color: #1e293b; margin-top: 2px; padding: 2px 3px; background: #f8fafc; border-left: 2px solid #6366f1; }
  .footer-meta { font-size: 9pt; color: #94a3b8; margin-top: 6px; border-top: 1px solid #e2e8f0; padding-top: 2px; }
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
