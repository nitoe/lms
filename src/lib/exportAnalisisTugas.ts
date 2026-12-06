/**
 * Ekspor analisis hasil TUGAS per siswa / per kelas sebagai PDF.
 *
 * Pola sama `exportAnalisisKuis.ts` (ANTIREGRESI §Kuis.ExportAnalisis): PDF dibuat lewat jendela cetak
 * browser («Cetak / Simpan PDF»), `window.open` dipanggil SINKRON di handler klik, HTML diisi setelah data
 * siap. Kop (nama sekolah, judul asesmen, meta, kotak «Paraf Guru»), identitas Nama/NIS, dan baris kartu
 * ringkasan SAMA dengan analisis kuis; isinya disesuaikan untuk asesmen kinerja:
 * rincian per aspek rubrik, capaian per tahap dan per TP, bukti pengumpulan, umpan balik guru + poin
 * perbaikan, riwayat percobaan. ANTIREGRESI §Tugas.ExportAnalisis.
 *
 * Modul ini MURNI (tanpa Firebase; hanya `import type` dari modul lain) agar rumusnya bisa diuji di luar
 * aplikasi. Data = nilai yang TERSIMPAN (`BarisNilaiTugas`), bukan draf yang belum disimpan.
 */
import type { KategoriPenilaian, PengaturanPenilaianTugas, RentangPredikat, TugasLms } from '../types/tugas'
import { LABEL_TAHAP } from '../types/tugas'
import type { BarisNilaiTugas } from './nilaiTugas'
import type { PengumpulanDok } from './pengumpulan'

const NAMA_SEKOLAH = 'SD Muhammadiyah 01 Kukusan'
/** Batas ketuntasan bawaan (selaras «default KKM/KKTP 70» pada rentang predikat). */
export const KKM_TUGAS_BAWAAN = 70

export type OpsiExportAnalisisTugas = {
  /** Batas ketuntasan (persen). Default 70. */
  kkm?: number
  tahunPelajaran?: string
  semester?: 'ganjil' | 'genap'
  /** Override judul formal (default dari jenis penilaian). */
  judulDokumen?: string
  /** Sertakan lembar «Ringkasan kelas» di awal PDF kelas (default true). */
  ringkasanKelas?: boolean
}

/** Pemetaan siswa → dokumen pengumpulan yang mewakilinya (kiriman sendiri atau milik kelompok). */
export type AmbilPengumpulan = (siswaId: string) => PengumpulanDok | null | undefined

export type BarisAspekAnalisis = {
  no: number
  id: string
  nama: string
  deskripsi: string
  tahap: string
  mapel: string
  sumber: 'Bukti' | 'Observasi'
  /** Bobot relatif dalam persen (jumlah seluruh aspek = 100). */
  bobotPersen: number
  skor: number | null
  predikat: string
  rataKelas: number | null
  /** Selisih skor siswa dengan rata-rata kelas (null bila salah satunya tidak ada). */
  selisih: number | null
}

export type CapaianTahapAnalisis = { tahap: string; jumlahAspek: number; persenSiswa: number | null; persenKelas: number | null }
export type CapaianTpTugas = { label: string; deskripsi: string; persenSiswa: number | null; persenKelas: number | null }

export type BarisBuktiAnalisis = { label: string; jenis: string; wajib: boolean; status: 'Terkirim' | 'Belum dikirim'; keterangan: string }

export type BarisRiwayatAnalisis = { ke: number; nilai: number; predikat: string; waktu: string; komentar: string }

export type AnalisisTugasDokumen = {
  sekolah: string
  judulAsesmen: string
  judulTugas: string
  mapel: string
  kelas: string
  tahunPelajaran: string
  tenggat: string
  siswaNama: string
  nis: string
  nilai: number | null
  predikat: string
  keteranganPredikat: string
  peringkat: number | null
  totalDinilai: number
  statusTuntas: 'Tuntas' | 'Belum tuntas' | 'Belum dinilai'
  kkm: number
  rataKelas: number | null
  /** «Ke-2 dari 3», «1 kali», «Ke-2 (tanpa batas)». */
  percobaanTeks: string
  /** Keterangan bila nilai yang dipakai (rapor) berbeda dengan percobaan terakhir. */
  catatanNilaiDipakai: string
  aspek: BarisAspekAnalisis[]
  tahap: CapaianTahapAnalisis[]
  capaianTp: CapaianTpTugas[]
  catatanTp: string
  bukti: BarisBuktiAnalisis[]
  /** Ringkasan pengumpulan: «Dikumpulkan 3 Des 2026, 10.15 · Tepat waktu». Kosong bila tak ada data. */
  pengumpulanTeks: string
  komentar: string
  poinPerbaikan: string[]
  riwayat: BarisRiwayatAnalisis[]
}

// ---------------------------------------------------------------------------
// Pembantu
// ---------------------------------------------------------------------------

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function fmtAngka(n: number, digit = 1): string {
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(digit).replace('.', ',')
}

function potongTampil(s: string, maks: number): string {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim()
  return t.length <= maks ? t : `${t.slice(0, maks - 1).trimEnd()}…`
}

function bulat1(n: number): number {
  return Math.round(n * 10) / 10
}

function rata(arr: number[]): number | null {
  return arr.length ? bulat1(arr.reduce((a, b) => a + b, 0) / arr.length) : null
}

function tahunOtomatis(): string {
  const d = new Date()
  const y = d.getFullYear()
  return d.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`
}

function semesterOtomatis(): 'ganjil' | 'genap' {
  return new Date().getMonth() >= 6 ? 'ganjil' : 'genap'
}

/** Judul formal: SAMA dengan analisis kuis untuk STS/SAS/SLM; latihan = «Asesmen Kinerja Latihan». */
export function judulUtamaTugas(jenis: string | undefined, semester: 'ganjil' | 'genap'): string {
  const sem = semester === 'genap' ? 'Genap' : 'Ganjil'
  if (jenis === 'sts') return `Asesmen Sumatif Tengah Semester ${sem}`
  if (jenis === 'sas') return `Asesmen Sumatif Akhir Semester ${sem}`
  if (jenis === 'slm' || jenis === undefined) return 'Asesmen Sumatif Lingkup Materi'
  return 'Asesmen Kinerja Latihan'
}

function msDari(v: unknown): number {
  if (!v) return 0
  if (v instanceof Date) return v.getTime()
  if (typeof v === 'object' && v !== null && 'seconds' in v) return Number((v as { seconds: number }).seconds) * 1000
  if (typeof v === 'string' || typeof v === 'number') {
    const t = new Date(v).getTime()
    return Number.isNaN(t) ? 0 : t
  }
  return 0
}

function fmtWaktu(ms: number, dengan = true): string {
  if (!ms) return '—'
  return new Date(ms).toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(dengan ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
}

function slotFoto(id: string): number {
  const m = /_(10|[1-9])$/.exec(id)
  return m ? Number(m[1]) : 0
}

/** Predikat dari nilai: baris rentang yang memuat nilai (mirror `predikatDariNilai`, tanpa impor Firebase). */
export function predikatUntukNilai(nilai: number, rentang: RentangPredikat[]): RentangPredikat | null {
  const n = Math.max(0, Math.min(100, nilai))
  const urut = [...rentang].sort((a, b) => a.min - b.min)
  for (const r of urut) if (n >= r.min && n <= r.max) return r
  if (!urut.length) return null
  return n < urut[0].min ? urut[0] : urut[urut.length - 1]
}

/** Nilai yang dipakai (rapor) lebih dulu, lalu nilai akhir percobaan terakhir. */
export function nilaiBarisTugas(b: BarisNilaiTugas): number | null {
  if (typeof b.nilaiDipakai === 'number' && Number.isFinite(b.nilaiDipakai)) return b.nilaiDipakai
  if (typeof b.nilaiAkhir === 'number' && Number.isFinite(b.nilaiAkhir)) return b.nilaiAkhir
  return null
}

/** Bobot relatif (persen). Semua kosong/0 → rata. */
export function bobotPersenKategori(kategori: KategoriPenilaian[]): Record<string, number> {
  const w = kategori.map((k) => (typeof k.bobot === 'number' && k.bobot > 0 ? k.bobot : 0))
  const adaBobot = w.some((x) => x > 0)
  const eff = adaBobot ? w.map((x) => (x > 0 ? x : 0)) : kategori.map(() => 1)
  const total = eff.reduce((a, b) => a + b, 0) || 1
  return Object.fromEntries(kategori.map((k, i) => [k.id, bulat1((eff[i] / total) * 100)]))
}

function rataBerbobot(
  pasangan: { skor: number | null; bobot: number }[],
): number | null {
  const ada = pasangan.filter((p) => p.skor !== null)
  if (!ada.length) return null
  const total = ada.reduce((a, p) => a + p.bobot, 0) || 1
  return bulat1(ada.reduce((a, p) => a + (p.skor as number) * p.bobot, 0) / total)
}

function teksPercobaan(tugas: TugasLms, b: BarisNilaiTugas): string {
  const ke = Math.max(1, b.percobaanKe || 1)
  const m = tugas.kesempatanMaks
  if (m === 0) return `Ke-${ke} (tanpa batas)`
  if (typeof m === 'number' && m >= 2) return `Ke-${ke} dari ${Math.floor(m)}`
  return '1 kali'
}

// ---------------------------------------------------------------------------
// Pembangun data (murni)
// ---------------------------------------------------------------------------

/** Ringkasan satu kelas: dipakai lembar «Ringkasan kelas» dan peringkat. */
export type RingkasanKelasTugas = {
  jumlahSiswa: number
  jumlahDinilai: number
  belumDinilai: number
  rata: number | null
  tertinggi: number | null
  terendah: number | null
  tuntas: number
  belumTuntas: number
  sebaranPredikat: { predikat: string; keterangan: string; jumlah: number }[]
  aspek: { nama: string; bobotPersen: number; rata: number | null; dibawahKkm: number }[]
  perluPerhatian: { nama: string; nilai: number | null; alasan: string }[]
}

export function bangunRingkasanKelas(
  pengaturan: PengaturanPenilaianTugas,
  semua: BarisNilaiTugas[],
  opsi: OpsiExportAnalisisTugas = {},
  ambil?: AmbilPengumpulan,
): RingkasanKelasTugas {
  const kkm = opsi.kkm ?? KKM_TUGAS_BAWAAN
  const dinilai = semua.filter((b) => nilaiBarisTugas(b) !== null)
  const nilai = dinilai.map((b) => nilaiBarisTugas(b) as number)
  const bobot = bobotPersenKategori(pengaturan.kategori)
  const sebaran = [...pengaturan.rentangPredikat]
    .sort((a, b) => b.min - a.min)
    .map((r) => ({
      predikat: r.predikat,
      keterangan: r.keterangan ?? '',
      // Aturan tunggal: predikat tersimpan; bila kosong → dari nilai.
      jumlah: dinilai.filter(
        (b) =>
          (b.predikat || predikatUntukNilai(nilaiBarisTugas(b) as number, pengaturan.rentangPredikat)?.predikat || '') ===
          r.predikat,
      ).length,
    }))
  const aspek = pengaturan.kategori.map((k) => {
    const skor = dinilai.map((b) => b.perKategori[k.id]).filter((v): v is number => typeof v === 'number')
    return { nama: k.nama, bobotPersen: bobot[k.id] ?? 0, rata: rata(skor), dibawahKkm: skor.filter((v) => v < kkm).length }
  })
  const perhatian: RingkasanKelasTugas['perluPerhatian'] = []
  for (const b of semua) {
    const n = nilaiBarisTugas(b)
    if (n === null) {
      perhatian.push({ nama: b.siswaNama, nilai: null, alasan: ambil && !ambil(b.siswaId) ? 'Belum mengumpulkan' : 'Belum dinilai' })
    } else if (n < kkm) {
      perhatian.push({ nama: b.siswaNama, nilai: n, alasan: b.bukaPerbaikan ? 'Di bawah KKM · sedang perbaikan' : 'Di bawah KKM' })
    }
  }
  perhatian.sort((a, b) => (a.nilai ?? -1) - (b.nilai ?? -1) || a.nama.localeCompare(b.nama, 'id'))
  return {
    jumlahSiswa: semua.length,
    jumlahDinilai: dinilai.length,
    belumDinilai: semua.length - dinilai.length,
    rata: rata(nilai),
    tertinggi: nilai.length ? Math.max(...nilai) : null,
    terendah: nilai.length ? Math.min(...nilai) : null,
    tuntas: nilai.filter((n) => n >= kkm).length,
    belumTuntas: nilai.filter((n) => n < kkm).length,
    sebaranPredikat: sebaran,
    aspek,
    perluPerhatian: perhatian,
  }
}

export function bangunAnalisisTugasSiswa(
  tugas: TugasLms,
  pengaturan: PengaturanPenilaianTugas,
  baris: BarisNilaiTugas,
  semua: BarisNilaiTugas[],
  opsi: OpsiExportAnalisisTugas = {},
  ambil?: AmbilPengumpulan,
): AnalisisTugasDokumen {
  const kkm = opsi.kkm ?? KKM_TUGAS_BAWAAN
  const semester = opsi.semester ?? semesterOtomatis()
  const rentang = pengaturan.rentangPredikat
  const kategori = pengaturan.kategori
  const bobot = bobotPersenKategori(kategori)
  const dinilai = semua.filter((b) => nilaiBarisTugas(b) !== null)
  const nilai = nilaiBarisTugas(baris)
  const rataKelas = rata(dinilai.map((b) => nilaiBarisTugas(b) as number))

  const rataKategori = (id: string) =>
    rata(dinilai.map((b) => b.perKategori[id]).filter((v): v is number => typeof v === 'number'))

  const aspekMentah = kategori.map((k, i): BarisAspekAnalisis => {
    const v = baris.perKategori[k.id]
    const skor = typeof v === 'number' && Number.isFinite(v) ? v : null
    const rk = rataKategori(k.id)
    return {
      no: i + 1,
      id: k.id,
      nama: k.nama,
      deskripsi: k.deskripsi ?? '',
      tahap: k.tahap ? LABEL_TAHAP[k.tahap] : '',
      mapel: k.mapel ?? '',
      sumber: k.sumber === 'observasi' ? 'Observasi' : 'Bukti',
      bobotPersen: bobot[k.id] ?? 0,
      skor,
      predikat: skor === null ? '' : (predikatUntukNilai(skor, rentang)?.predikat ?? ''),
      rataKelas: rk,
      selisih: skor !== null && rk !== null ? bulat1(skor - rk) : null,
    }
  })
  // Yang perlu ditingkatkan di atas (skor terendah dulu); belum dinilai di akhir; urutan rubrik sebagai pemutus.
  const aspek = [...aspekMentah].sort((a, b) => {
    if (a.skor === null && b.skor === null) return a.no - b.no
    if (a.skor === null) return 1
    if (b.skor === null) return -1
    return a.skor - b.skor || a.no - b.no
  })

  // Capaian per tahap
  const daftarTahap = [...new Set(kategori.map((k) => k.tahap).filter((t): t is NonNullable<typeof t> => !!t))]
  const tahap: CapaianTahapAnalisis[] = daftarTahap.map((t) => {
    const ks = kategori.filter((k) => k.tahap === t)
    return {
      tahap: LABEL_TAHAP[t],
      jumlahAspek: ks.length,
      persenSiswa: rataBerbobot(ks.map((k) => ({ skor: aspekMentah.find((a) => a.id === k.id)?.skor ?? null, bobot: bobot[k.id] ?? 1 }))),
      persenKelas: rataBerbobot(ks.map((k) => ({ skor: rataKategori(k.id), bobot: bobot[k.id] ?? 1 }))),
    }
  })

  // Capaian per TP: tugas menilai semua TP sekaligus → disamakan dengan nilai akhir (dinyatakan jujur di catatan).
  const tp = (tugas.tpList ?? []).map((t) => ({
    label: `TP ${t.nomor}`,
    deskripsi: t.nama,
    persenSiswa: nilai,
    persenKelas: rataKelas,
  }))
  const catatanTp = tp.length
    ? 'Tugas ini menilai seluruh TP di atas secara bersamaan; rubriknya tidak dipisah per TP, sehingga capaian tiap TP sama dengan nilai akhir tugas.'
    : ''

  // Bukti pengumpulan
  const dok = ambil?.(baris.siswaId) ?? null
  const bukti: BarisBuktiAnalisis[] = []
  let pengumpulanTeks = ''
  if (dok) {
    const slotAda = new Set(dok.fotoIds.map(slotFoto).filter(Boolean))
    for (const b of tugas.buktiList ?? []) {
      const video = b.jenis === 'video'
      let terisi: boolean
      let jumlah = 0
      if (video) {
        terisi = !!dok.videos?.[b.slot]
        jumlah = terisi ? 1 : 0
      } else {
        const slots = dok.buktiSlots?.[b.id]?.length ? dok.buktiSlots[b.id] : [b.slot]
        jumlah = [...new Set(slots)].filter((s) => slotAda.has(s)).length
        terisi = jumlah > 0
      }
      bukti.push({
        label: b.label,
        jenis: video ? 'Video' : 'Foto',
        wajib: b.wajib !== false,
        status: terisi ? 'Terkirim' : 'Belum dikirim',
        keterangan: terisi ? (video ? '1 video' : `${jumlah} foto`) : b.wajib !== false ? 'Bukti wajib' : 'Bukti opsional',
      })
    }
    const tenggat = msDari(tugas.tenggat)
    const kirim = dok.diubahMs || dok.dibuatMs
    const status = !tenggat || !kirim ? '' : kirim <= tenggat ? ' · Tepat waktu' : ' · Terlambat'
    pengumpulanTeks =
      `Dikumpulkan ${fmtWaktu(kirim)}${status}` + (dok.diunggahOlehGuru ? ' · Diunggah guru atas nama siswa' : '')
  }

  const pred = baris.predikat || (nilai === null ? '' : (predikatUntukNilai(nilai, rentang)?.predikat ?? ''))
  const ketPred = rentang.find((r) => r.predikat === pred)?.keterangan ?? ''
  const peringkat =
    nilai === null ? null : 1 + dinilai.filter((b) => (nilaiBarisTugas(b) as number) > nilai).length

  const riwayat: BarisRiwayatAnalisis[] = [...(baris.riwayat ?? [])]
    .sort((a, b) => a.ke - b.ke)
    .map((r) => ({
      ke: r.ke,
      nilai: r.nilai,
      predikat: r.predikat || (predikatUntukNilai(r.nilai, rentang)?.predikat ?? ''),
      waktu: r.ms ? fmtWaktu(r.ms) : '—',
      komentar: r.komentar ?? '',
    }))

  const poin = (baris.poin || '')
    .split(/\r?\n/)
    .map((x) => x.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)

  const dipakai = typeof baris.nilaiDipakai === 'number' ? baris.nilaiDipakai : null
  const terakhir = typeof baris.nilaiAkhir === 'number' ? baris.nilaiAkhir : null
  const catatanNilaiDipakai =
    dipakai !== null && terakhir !== null && Math.abs(dipakai - terakhir) > 0.049
      ? `Nilai yang dipakai (${tugas.nilaiDipakai === 'terakhir' ? 'percobaan terakhir' : 'terbaik'}): ${fmtAngka(dipakai)}. Percobaan terakhir: ${fmtAngka(terakhir)}.`
      : ''

  return {
    sekolah: NAMA_SEKOLAH,
    judulAsesmen: opsi.judulDokumen?.trim() || judulUtamaTugas(tugas.jenisPenilaian, semester),
    judulTugas: tugas.judul,
    mapel: tugas.mapel,
    kelas: tugas.kelas,
    tahunPelajaran: opsi.tahunPelajaran?.trim() || tahunOtomatis(),
    tenggat: msDari(tugas.tenggat) ? fmtWaktu(msDari(tugas.tenggat)) : '',
    siswaNama: baris.siswaNama,
    nis: baris.siswaId,
    nilai,
    predikat: pred,
    keteranganPredikat: ketPred,
    peringkat,
    totalDinilai: dinilai.length,
    statusTuntas: nilai === null ? 'Belum dinilai' : nilai >= kkm ? 'Tuntas' : 'Belum tuntas',
    kkm,
    rataKelas,
    percobaanTeks: teksPercobaan(tugas, baris),
    catatanNilaiDipakai,
    aspek,
    tahap,
    capaianTp: tp,
    catatanTp,
    bukti,
    pengumpulanTeks,
    komentar: (baris.komentar || '').trim(),
    poinPerbaikan: poin,
    riwayat,
  }
}

// ---------------------------------------------------------------------------
// HTML
// ---------------------------------------------------------------------------

function kop(d: { sekolah: string; judulAsesmen: string; judulTugas: string; mapel: string; kelas: string; tahunPelajaran: string }): string {
  const meta = [d.mapel, d.kelas ? `Kelas ${d.kelas}` : '', d.tahunPelajaran].filter(Boolean).join(' · ')
  return `<header class="kop">
  <div class="paraf"><span>Paraf Guru</span></div>
  <div class="kop-sekolah">${esc(d.sekolah)}</div>
  <div class="kop-judul">${esc(d.judulAsesmen)}</div>
  <div class="kop-meta">${esc(meta)}</div>
</header>
<div class="judul-tugas"><span>Tugas</span>${esc(d.judulTugas)}</div>`
}

/** Batang skor: isi = skor siswa; penanda kuning = rata-rata kelas; merah bila di bawah KKM. */
function batang(skor: number | null, rataKelas: number | null, kkm: number): string {
  if (skor === null) return '<div class="bar kosong"></div>'
  const w = Math.max(0, Math.min(100, skor))
  const tanda = rataKelas === null ? '' : `<b style="left:${Math.max(0, Math.min(100, rataKelas))}%"></b>`
  return `<div class="bar${skor < kkm ? ' rendah' : ''}"><i style="width:${w}%"></i>${tanda}</div>`
}

function kartu(k: string, v: string, kelas = ''): string {
  return `<div class="kartu${kelas ? ` ${kelas}` : ''}"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`
}

export function htmlAnalisisTugasSiswa(d: AnalisisTugasDokumen): string {
  const tuntas = d.statusTuntas === 'Tuntas'
  const warnaStatus = d.statusTuntas === 'Belum dinilai' ? '' : tuntas ? 'ok' : 'tdk'

  const barisAspek = d.aspek
    .map((a) => {
      const sel =
        a.selisih === null ? '—' : `${a.selisih > 0 ? '+' : ''}${fmtAngka(a.selisih)}`
      const kls = a.selisih === null ? '' : a.selisih >= 0 ? 'st-benar' : 'st-salah'
      const info = [a.tahap, a.mapel && a.mapel !== d.mapel ? a.mapel : '', a.sumber === 'Observasi' ? 'Observasi guru' : '']
        .filter(Boolean)
        .join(' · ')
      return `<tbody class="butir">
<tr>
  <td class="c no">${a.no}</td>
  <td><b>${esc(a.nama)}</b>${info ? `<div class="info">${esc(info)}</div>` : ''}</td>
  <td class="c">${fmtAngka(a.bobotPersen)}%</td>
  <td class="c"><b>${a.skor === null ? '—' : fmtAngka(a.skor)}</b></td>
  <td class="c">${esc(a.predikat || '—')}</td>
  <td class="c">${a.rataKelas === null ? '—' : fmtAngka(a.rataKelas)}</td>
  <td class="c ${kls}">${sel}</td>
</tr>
<tr class="trbar"><td></td><td colspan="6">${batang(a.skor, a.rataKelas, d.kkm)}</td></tr>
${a.deskripsi ? `<tr class="trcat"><td></td><td colspan="6" class="pedoman">${esc(potongTampil(a.deskripsi, 220))}</td></tr>` : ''}
</tbody>`
    })
    .join('\n')

  const tahapHtml = d.tahap
    .map(
      (t) => `<tr>
  <td>${esc(t.tahap)}</td>
  <td class="c">${t.jumlahAspek}</td>
  <td class="c"><b>${t.persenSiswa === null ? '—' : fmtAngka(t.persenSiswa) + '%'}</b></td>
  <td class="c">${t.persenKelas === null ? '—' : fmtAngka(t.persenKelas) + '%'}</td>
  <td>${batang(t.persenSiswa, t.persenKelas, d.kkm)}</td>
</tr>`,
    )
    .join('')

  const tpHtml = d.capaianTp
    .map(
      (t) => `<tr>
  <td class="c">${esc(t.label)}</td>
  <td>${esc(t.deskripsi)}</td>
  <td class="c">${t.persenSiswa === null ? '—' : fmtAngka(t.persenSiswa) + '%'}</td>
  <td class="c">${t.persenKelas === null ? '—' : fmtAngka(t.persenKelas) + '%'}</td>
</tr>`,
    )
    .join('')

  const buktiHtml = d.bukti
    .map(
      (b) => `<tr>
  <td>${esc(b.label)}</td>
  <td class="c">${esc(b.jenis)}</td>
  <td class="c">${b.wajib ? 'Wajib' : 'Opsional'}</td>
  <td class="c ${b.status === 'Terkirim' ? 'st-benar' : b.wajib ? 'st-salah' : 'st-kurang'}">${esc(b.status)}</td>
  <td>${esc(b.keterangan)}</td>
</tr>`,
    )
    .join('')

  const riwayatHtml = d.riwayat
    .map(
      (r) => `<tr>
  <td class="c">${r.ke}</td>
  <td class="c"><b>${fmtAngka(r.nilai)}</b></td>
  <td class="c">${esc(r.predikat || '—')}</td>
  <td>${esc(r.waktu)}</td>
  <td>${esc(potongTampil(r.komentar, 200))}</td>
</tr>`,
    )
    .join('')

  const kaki = [
    `Dicetak ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    `Ketuntasan: nilai ≥ ${fmtAngka(d.kkm)}`,
    'Hanya nilai yang sudah tersimpan',
    'LMS SD Muhammadiyah 01 Kukusan',
  ].join(' · ')

  const poinHtml = d.poinPerbaikan.length
    ? `<ol class="poin">${d.poinPerbaikan.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>`
    : ''

  return `<section class="lembar">
${kop(d)}

<div class="identitas">Nama: <b>${esc(d.siswaNama)}</b><span class="nis">NIS: <b>${esc(d.nis || '—')}</b></span></div>
${d.pengumpulanTeks || d.tenggat ? `<div class="identitas kecil">${[d.tenggat ? `Tenggat: ${esc(d.tenggat)}` : '', esc(d.pengumpulanTeks)].filter(Boolean).join(' &nbsp;·&nbsp; ')}</div>` : ''}

<div class="kartu-baris">
  ${kartu('Nilai', d.nilai === null ? '—' : fmtAngka(d.nilai), 'nilai')}
  ${kartu('Predikat', `${esc(d.predikat || '—')}${d.keteranganPredikat ? `<small>${esc(d.keteranganPredikat)}</small>` : ''}`)}
  ${kartu('Peringkat', d.peringkat === null ? '—' : `${d.peringkat} dari ${d.totalDinilai}`)}
  ${kartu('Status', `<span class="${warnaStatus}">${esc(d.statusTuntas)}</span>`)}
  ${kartu('Percobaan', esc(d.percobaanTeks))}
</div>
${d.rataKelas !== null ? `<p class="ket-kartu">Rata-rata kelas ${fmtAngka(d.rataKelas)}${d.nilai !== null ? ` · selisih ${d.nilai - d.rataKelas >= 0 ? '+' : ''}${fmtAngka(Math.round((d.nilai - d.rataKelas) * 10) / 10)}` : ''}${d.catatanNilaiDipakai ? ` · ${esc(d.catatanNilaiDipakai)}` : ''}</p>` : d.catatanNilaiDipakai ? `<p class="ket-kartu">${esc(d.catatanNilaiDipakai)}</p>` : ''}

${
  d.aspek.length
    ? `<p class="judul-rincian">Rincian per aspek penilaian (yang perlu ditingkatkan di atas)</p>
<table class="grid asp">
  <colgroup><col class="a-no" /><col class="a-nama" /><col class="a-bobot" /><col class="a-skor" /><col class="a-pred" /><col class="a-rata" /><col class="a-sel" /></colgroup>
  <thead><tr><th>No</th><th>Aspek yang dinilai</th><th class="c">Bobot</th><th class="c">Skor</th><th class="c">Predikat</th><th class="c">Rata-rata kelas</th><th class="c">Selisih</th></tr></thead>
  ${barisAspek}
</table>
<p class="legenda"><span class="lg isi"></span> skor siswa <span class="lg tanda"></span> rata-rata kelas <span class="lg rendah"></span> di bawah ketuntasan</p>`
    : ''
}

${
  d.tahap.length
    ? `<p class="sub">Capaian per tahap kegiatan</p>
<table class="grid thp">
  <colgroup><col class="h-tahap" /><col class="h-n" /><col class="h-pct" /><col class="h-pct" /><col class="h-bar" /></colgroup>
  <thead><tr><th>Tahap</th><th class="c">Aspek</th><th class="c">Siswa</th><th class="c">Kelas</th><th></th></tr></thead>
  <tbody>${tahapHtml}</tbody>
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

${
  d.bukti.length
    ? `<p class="sub">Bukti pengumpulan</p>
<table class="grid bkt">
  <colgroup><col class="b-label" /><col class="b-jenis" /><col class="b-wajib" /><col class="b-status" /><col class="b-ket" /></colgroup>
  <thead><tr><th>Bukti yang diminta</th><th class="c">Jenis</th><th class="c">Sifat</th><th class="c">Status</th><th>Keterangan</th></tr></thead>
  <tbody>${buktiHtml}</tbody>
</table>`
    : ''
}

${
  d.komentar || poinHtml
    ? `<p class="sub">Umpan balik guru</p>
<div class="umpan">
${d.komentar ? `<p class="komentar">${esc(d.komentar)}</p>` : ''}
${poinHtml ? `<p class="mini">Yang perlu diperbaiki</p>${poinHtml}` : ''}
</div>`
    : ''
}

${
  d.riwayat.length > 1
    ? `<p class="sub">Riwayat percobaan</p>
<table class="grid rwt">
  <colgroup><col class="w-ke" /><col class="w-nilai" /><col class="w-pred" /><col class="w-waktu" /><col class="w-kom" /></colgroup>
  <thead><tr><th class="c">Ke</th><th class="c">Nilai</th><th class="c">Predikat</th><th>Waktu</th><th>Catatan guru</th></tr></thead>
  <tbody>${riwayatHtml}</tbody>
</table>`
    : ''
}

<p class="kaki">${esc(kaki)}</p>
</section>`
}

function htmlRingkasanKelas(
  tugas: TugasLms,
  r: RingkasanKelasTugas,
  semua: BarisNilaiTugas[],
  pengaturan: PengaturanPenilaianTugas,
  opsi: OpsiExportAnalisisTugas,
  ambil?: AmbilPengumpulan,
): string {
  const kkm = opsi.kkm ?? KKM_TUGAS_BAWAAN
  const semester = opsi.semester ?? semesterOtomatis()
  const info = {
    sekolah: NAMA_SEKOLAH,
    judulAsesmen: opsi.judulDokumen?.trim() || judulUtamaTugas(tugas.jenisPenilaian, semester),
    judulTugas: tugas.judul,
    mapel: tugas.mapel,
    kelas: tugas.kelas,
    tahunPelajaran: opsi.tahunPelajaran?.trim() || tahunOtomatis(),
  }
  const maksSebaran = Math.max(1, ...r.sebaranPredikat.map((s) => s.jumlah))
  const sebaranHtml = r.sebaranPredikat
    .map(
      (s) => `<tr>
  <td class="c"><b>${esc(s.predikat)}</b></td>
  <td>${esc(s.keterangan)}</td>
  <td class="c">${s.jumlah}</td>
  <td><div class="bar"><i style="width:${Math.round((s.jumlah / maksSebaran) * 100)}%"></i></div></td>
</tr>`,
    )
    .join('')
  const aspekHtml = r.aspek
    .map(
      (a) => `<tr>
  <td>${esc(a.nama)}</td>
  <td class="c">${fmtAngka(a.bobotPersen)}%</td>
  <td class="c"><b>${a.rata === null ? '—' : fmtAngka(a.rata)}</b></td>
  <td class="c">${a.dibawahKkm}</td>
  <td>${batang(a.rata, null, kkm)}</td>
</tr>`,
    )
    .join('')
  const urut = [...semua].sort((a, b) => (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id'))
  const daftarHtml = urut
    .map((b, i) => {
      const n = nilaiBarisTugas(b)
      const pred = b.predikat || (n === null ? '' : (predikatUntukNilai(n, pengaturan.rentangPredikat)?.predikat ?? ''))
      const st = n === null ? 'Belum dinilai' : n >= kkm ? 'Tuntas' : 'Belum tuntas'
      const kumpul = ambil ? (ambil(b.siswaId) ? 'Ya' : 'Belum') : '—'
      return `<tr>
  <td class="c no">${i + 1}</td>
  <td>${esc(b.siswaNama)}</td>
  <td class="c"><b>${n === null ? '—' : fmtAngka(n)}</b></td>
  <td class="c">${esc(pred || '—')}</td>
  <td class="c ${n === null ? 'st-kurang' : n >= kkm ? 'st-benar' : 'st-salah'}">${st}</td>
  <td class="c">${kumpul}</td>
</tr>`
    })
    .join('')
  const perhatianHtml = r.perluPerhatian.length
    ? `<p class="sub">Perlu perhatian</p>
<table class="grid prh">
  <colgroup><col class="p-nama" /><col class="p-nilai" /><col class="p-alasan" /></colgroup>
  <thead><tr><th>Siswa</th><th class="c">Nilai</th><th>Keterangan</th></tr></thead>
  <tbody>${r.perluPerhatian
    .map((p) => `<tr><td>${esc(p.nama)}</td><td class="c">${p.nilai === null ? '—' : fmtAngka(p.nilai)}</td><td>${esc(p.alasan)}</td></tr>`)
    .join('')}</tbody>
</table>`
    : ''
  return `<section class="lembar">
${kop(info)}

<div class="identitas">Ringkasan kelas <b>${esc(tugas.kelas)}</b><span class="nis">${r.jumlahDinilai} dari ${r.jumlahSiswa} siswa sudah dinilai</span></div>

<div class="kartu-baris">
  ${kartu('Rata-rata', r.rata === null ? '—' : fmtAngka(r.rata), 'nilai')}
  ${kartu('Tertinggi', r.tertinggi === null ? '—' : fmtAngka(r.tertinggi))}
  ${kartu('Terendah', r.terendah === null ? '—' : fmtAngka(r.terendah))}
  ${kartu('Tuntas', `<span class="ok">${r.tuntas}</span> dari ${r.jumlahDinilai}`)}
  ${kartu('Belum dinilai', String(r.belumDinilai))}
</div>

<p class="judul-rincian">Gambaran hasil kelas</p>
<p class="sub">Sebaran predikat</p>
<table class="grid sbr">
  <colgroup><col class="s-pred" /><col class="s-ket" /><col class="s-n" /><col class="s-bar" /></colgroup>
  <thead><tr><th class="c">Predikat</th><th>Keterangan</th><th class="c">Siswa</th><th></th></tr></thead>
  <tbody>${sebaranHtml}</tbody>
</table>

${
  r.aspek.length
    ? `<p class="sub">Rata-rata per aspek penilaian</p>
<table class="grid asr">
  <colgroup><col class="r-nama" /><col class="r-bobot" /><col class="r-rata" /><col class="r-bwh" /><col class="r-bar" /></colgroup>
  <thead><tr><th>Aspek</th><th class="c">Bobot</th><th class="c">Rata-rata</th><th class="c">Di bawah KKM</th><th></th></tr></thead>
  <tbody>${aspekHtml}</tbody>
</table>`
    : ''
}

<p class="sub">Daftar nilai siswa</p>
<table class="grid dft">
  <colgroup><col class="d-no" /><col class="d-nama" /><col class="d-nilai" /><col class="d-pred" /><col class="d-st" /><col class="d-kmp" /></colgroup>
  <thead><tr><th>No</th><th>Nama</th><th class="c">Nilai</th><th class="c">Predikat</th><th class="c">Status</th><th class="c">Kumpul</th></tr></thead>
  <tbody>${daftarHtml}</tbody>
</table>

${perhatianHtml}

<p class="kaki">${esc(
    [
      `Dicetak ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}`,
      `Ketuntasan: nilai ≥ ${fmtAngka(kkm)}`,
      'Hanya nilai yang sudah tersimpan',
      'LMS SD Muhammadiyah 01 Kukusan',
    ].join(' · '),
  )}</p>
</section>`
}

const CSS_ANALISIS_TUGAS = `
  @page { size: A4 portrait; margin: 10mm 11mm; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    font-family: 'Segoe UI', 'Noto Sans', Roboto, 'Helvetica Neue', Arial, sans-serif;
    font-size: 11pt; line-height: 1.3; color: #1e293b; background: #e2e8f0;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .no-print { font-size: 13px; }
  .bar-atas {
    position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;
    justify-content: space-between; padding: 10px 16px; background: #282768; color: #fff;
  }
  .bar-atas strong { display: block; font-size: 14px; }
  .bar-atas span { font-size: 12px; opacity: .9; }
  .bar-atas button {
    border: 0; border-radius: 999px; padding: 9px 20px; font: 700 13px inherit;
    background: #fff; color: #282768; cursor: pointer; white-space: nowrap;
  }
  .bar-atas button:hover { background: #eef2ff; }
  .petunjuk { max-width: 210mm; margin: 8px auto 0; padding: 0 4px; font-size: 12px; color: #475569; }

  .lembar {
    width: 210mm; min-height: 297mm; margin: 10px auto; padding: 10mm 11mm 12mm;
    background: #fff; box-shadow: 0 2px 14px rgba(15,23,42,.14);
  }
  .lembar + .lembar { break-before: page; page-break-before: always; }

  .kop { position: relative; text-align: center; padding: 0 39mm 3mm; min-height: 20mm; border-bottom: 1.2pt solid #1e293b; }
  .kop-sekolah { font-size: 13pt; font-weight: 700; color: #0f172a; }
  .kop-judul { font-size: 10.5pt; color: #475569; margin-top: 1mm; }
  .kop-meta { font-size: 10.5pt; color: #475569; }
  .paraf {
    position: absolute; right: 0; top: 0; width: 36mm; height: 17.5mm;
    border: .35mm solid #94a3b8; text-align: center; font-size: 9.5pt; color: #64748b; background: #fff;
  }
  .paraf span { display: block; border-bottom: .35mm solid #cbd5e1; padding: .6mm 0; }
  .judul-tugas {
    margin-top: 2.5mm; padding: 1.6mm 3mm; background: #eef1f8; border-left: 1.2mm solid #282768;
    font-size: 11.5pt; font-weight: 700; color: #0f172a;
  }
  .judul-tugas span {
    display: inline-block; margin-right: 2.5mm; font-size: 8.5pt; font-weight: 700; letter-spacing: .06em;
    text-transform: uppercase; color: #282768;
  }

  .identitas { margin-top: 3mm; font-size: 11.5pt; }
  .identitas .nis { margin-left: 8mm; }
  .identitas.kecil { margin-top: .8mm; font-size: 9.5pt; color: #64748b; }

  .kartu-baris { display: flex; gap: 2.5mm; margin-top: 2.5mm; align-items: stretch; }
  .kartu {
    flex: 1 1 0; border: .3mm solid #cbd5e1; border-radius: 2mm; padding: 1.8mm 2.6mm;
    display: flex; flex-direction: column; justify-content: center; min-width: 0;
  }
  .kartu .k { font-size: 9.5pt; color: #64748b; }
  .kartu .v { font-size: 12pt; font-weight: 700; color: #0f172a; }
  .kartu .v small { display: block; font-size: 7.5pt; font-weight: 400; color: #64748b; line-height: 1.15; }
  .kartu .v .ok, .kartu .v.ok { color: #15803d; }
  .kartu .v .tdk, .kartu .v.tdk { color: #b91c1c; }
  .kartu.nilai {
    flex: 0 0 26mm; align-items: center; text-align: center; border: .7mm solid #0f172a; border-radius: 2.5mm;
  }
  .kartu.nilai .k { font-size: 10pt; font-weight: 700; color: #0f172a; }
  .kartu.nilai .v { font-size: 25pt; line-height: 1.05; }
  .ket-kartu { margin: 1.2mm 0 0; font-size: 9.5pt; color: #64748b; }

  .judul-rincian { margin: 4mm 0 0; font-size: 11pt; font-weight: 700; color: #0f172a; }
  .sub { margin: 3mm 0 1mm; font-size: 11pt; font-weight: 700; color: #0f172a; break-after: avoid; page-break-after: avoid; }
  .mini { margin: 1.5mm 0 .5mm; font-size: 9.5pt; font-weight: 700; color: #475569; }

  table.grid { width: 100%; border-collapse: collapse; table-layout: fixed; margin: 0 0 1mm; }
  table.grid th {
    background: #eef1f5; color: #334155; font-size: 9.5pt; font-weight: 600; text-align: left;
    padding: 1.2mm 1.4mm; vertical-align: bottom; border-bottom: .3mm solid #cbd5e1; line-height: 1.2; overflow-wrap: normal;
  }
  table.grid td { padding: 1.2mm 1.6mm; vertical-align: top; font-size: 10.5pt; overflow-wrap: anywhere; border-bottom: .2mm solid #e2e8f0; }
  table.grid td.c, table.grid th.c { text-align: center; }
  table.grid td.no { text-align: left; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }

  /* Rincian aspek */
  table.asp col.a-no { width: 5%; } table.asp col.a-nama { width: 37%; } table.asp col.a-bobot { width: 9%; }
  table.asp col.a-skor { width: 9%; } table.asp col.a-pred { width: 11%; } table.asp col.a-rata { width: 17%; } table.asp col.a-sel { width: 12%; }
  table.asp tbody.butir { break-inside: avoid; page-break-inside: avoid; }
  table.asp tbody.butir > tr > td { border-bottom: 0; }
  table.asp tbody.butir > tr:first-child td { padding-top: 1.6mm; border-top: .2mm solid #e2e8f0; }
  table.asp tbody.butir:first-of-type > tr:first-child td { border-top: 0; }
  table.asp tbody.butir > tr:first-child { break-after: avoid; page-break-after: avoid; }
  table.asp tr.trbar td { padding-top: 0; padding-bottom: .8mm; }
  table.asp tr.trcat td { padding-top: 0; padding-bottom: 1.4mm; }
  .info { font-size: 9pt; color: #64748b; margin-top: .3mm; }
  .pedoman { font-size: 9.5pt; line-height: 1.25; color: #475569; font-style: italic; }

  .bar { position: relative; height: 3mm; background: #e2e8f0; border-radius: 1.5mm; }
  .bar i { display: block; height: 100%; background: #282768; border-radius: 1.5mm; }
  .bar.rendah i { background: #dc2626; }
  .bar.kosong { background: repeating-linear-gradient(135deg, #e2e8f0, #e2e8f0 1mm, #f8fafc 1mm, #f8fafc 2mm); }
  .bar b { position: absolute; top: -.7mm; width: .55mm; height: 4.4mm; background: #f59e0b; border-radius: .3mm; }
  .legenda { margin: .8mm 0 0; font-size: 8.5pt; color: #64748b; }
  .lg { display: inline-block; vertical-align: middle; margin: 0 1mm 0 3mm; }
  .lg.isi { width: 5mm; height: 2.2mm; background: #282768; border-radius: 1mm; margin-left: 0; }
  .lg.tanda { width: .7mm; height: 3.4mm; background: #f59e0b; }
  .lg.rendah { width: 5mm; height: 2.2mm; background: #dc2626; border-radius: 1mm; }

  table.thp col.h-tahap { width: 30%; } table.thp col.h-n { width: 9%; } table.thp col.h-pct { width: 13%; } table.thp col.h-bar { width: 35%; }
  table.tp col.t-tp { width: 10%; } table.tp col.t-desc { width: 64%; } table.tp col.t-pct { width: 13%; }
  .catatan-tp { margin: 1mm 0 0; font-size: 9.5pt; color: #92400e; }
  table.bkt col.b-label { width: 32%; } table.bkt col.b-jenis { width: 10%; } table.bkt col.b-wajib { width: 12%; }
  table.bkt col.b-status { width: 21%; } table.bkt col.b-ket { width: 25%; }
  table.rwt col.w-ke { width: 6%; } table.rwt col.w-nilai { width: 9%; } table.rwt col.w-pred { width: 11%; }
  table.rwt col.w-waktu { width: 22%; } table.rwt col.w-kom { width: 52%; }

  .umpan { break-inside: avoid; page-break-inside: avoid; border: .3mm solid #cbd5e1; border-left: 1.2mm solid #282768; border-radius: 1.5mm; padding: 2mm 3mm; }
  .umpan .komentar { margin: 0; font-size: 10.5pt; line-height: 1.4; white-space: pre-wrap; }
  .umpan ol.poin { margin: .5mm 0 0; padding-left: 5mm; font-size: 10.5pt; line-height: 1.35; }
  .umpan ol.poin li { margin: .4mm 0; }

  /* Ringkasan kelas */
  table.sbr col.s-pred { width: 11%; } table.sbr col.s-ket { width: 35%; } table.sbr col.s-n { width: 10%; } table.sbr col.s-bar { width: 44%; }
  table.asr col.r-nama { width: 38%; } table.asr col.r-bobot { width: 9%; } table.asr col.r-rata { width: 12%; }
  table.asr col.r-bwh { width: 14%; } table.asr col.r-bar { width: 27%; }
  table.dft col.d-no { width: 6%; } table.dft col.d-nama { width: 38%; } table.dft col.d-nilai { width: 11%; }
  table.dft col.d-pred { width: 12%; } table.dft col.d-st { width: 18%; } table.dft col.d-kmp { width: 15%; }
  table.dft td { padding: .8mm 1.4mm; font-size: 10pt; }
  table.prh col.p-nama { width: 45%; } table.prh col.p-nilai { width: 12%; } table.prh col.p-alasan { width: 43%; }

  .st-benar { color: #15803d; }
  .st-salah { color: #b91c1c; }
  .st-kurang { color: #a16207; }

  .kaki { margin: 3mm 0 0; padding-top: 1.2mm; border-top: .2mm solid #e2e8f0; font-size: 9pt; color: #94a3b8; }

  @media print {
    body { background: #fff; }
    .no-print { display: none !important; }
    .lembar { width: auto; min-height: 0; margin: 0; padding: 0; box-shadow: none; }
  }
`

function dokumenCetak(args: { judulBerkas: string; subjudul: string; lembar: string[] }): string {
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(args.judulBerkas)}</title>
<style>${CSS_ANALISIS_TUGAS}</style>
</head>
<body>
<div class="no-print bar-atas">
  <div>
    <strong>Pratinjau analisis hasil tugas</strong>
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

type InputCetak = {
  tugas: TugasLms
  pengaturan: PengaturanPenilaianTugas
  /** Seluruh baris nilai kelas (untuk peringkat dan rata-rata kelas). */
  semuaBaris: BarisNilaiTugas[]
  ambilPengumpulan?: AmbilPengumpulan
  opsi?: OpsiExportAnalisisTugas
}

/**
 * Buka pratinjau PDF analisis SATU siswa.
 * @param win jendela yang dibuka sinkron di handler klik: `window.open('about:blank', '_blank')`.
 */
export async function cetakAnalisisTugasSiswaPdf(
  win: Window | null,
  input: InputCetak & { baris: BarisNilaiTugas },
): Promise<void> {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan analisis…')
  const data = bangunAnalisisTugasSiswa(
    input.tugas,
    input.pengaturan,
    input.baris,
    input.semuaBaris,
    input.opsi,
    input.ambilPengumpulan,
  )
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas: bersihNamaBerkas(`Analisis ${data.siswaNama || 'siswa'} - ${data.judulTugas} ${data.kelas}`.trim()),
      subjudul: `${data.siswaNama} · ${data.judulTugas} · ${data.mapel} ${data.kelas}`.trim(),
      lembar: [htmlAnalisisTugasSiswa(data)],
    }),
  )
}

/**
 * Buka pratinjau PDF analisis SEMUA siswa yang sudah dinilai (satu PDF, ganti halaman per siswa, urut nama),
 * diawali lembar «Ringkasan kelas». Siswa yang belum dinilai dilewati (tercantum di ringkasan).
 */
export async function cetakAnalisisTugasKelasPdf(
  win: Window | null,
  input: InputCetak,
): Promise<{ jumlahSiswa: number; belumDinilai: number }> {
  const w = pastikanJendela(win)
  tulisPesan(w, 'Menyiapkan analisis kelas…')
  const opsi = input.opsi ?? {}
  const urut = input.semuaBaris
    .filter((b) => nilaiBarisTugas(b) !== null)
    .sort((a, b) => (a.siswaNama || '').localeCompare(b.siswaNama || '', 'id'))
  if (!urut.length) {
    throw new Error('Belum ada nilai tersimpan untuk dicetak. Simpan nilai siswa dulu.')
  }
  const lembar: string[] = []
  if (opsi.ringkasanKelas !== false) {
    const r = bangunRingkasanKelas(input.pengaturan, input.semuaBaris, opsi, input.ambilPengumpulan)
    lembar.push(htmlRingkasanKelas(input.tugas, r, input.semuaBaris, input.pengaturan, opsi, input.ambilPengumpulan))
  }
  for (const b of urut) {
    lembar.push(
      htmlAnalisisTugasSiswa(
        bangunAnalisisTugasSiswa(input.tugas, input.pengaturan, b, input.semuaBaris, opsi, input.ambilPengumpulan),
      ),
    )
  }
  tulisDokumen(
    w,
    dokumenCetak({
      judulBerkas: bersihNamaBerkas(`Analisis kelas ${input.tugas.kelas || ''} - ${input.tugas.mapel || ''} - ${input.tugas.judul || 'tugas'}`),
      subjudul: `${input.tugas.judul || 'Tugas'} · ${input.tugas.mapel} ${input.tugas.kelas} · ${urut.length} siswa`,
      lembar,
    }),
  )
  return { jumlahSiswa: urut.length, belumDinilai: input.semuaBaris.length - urut.length }
}
