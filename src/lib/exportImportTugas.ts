/**
 * Export / import template tugas LMS.
 *
 * Format JSON (versi 1):
 * {
 *   versi: 1,
 *   jenis: "tugas-lms",
 *   dieksporPada?: ISO string,
 *   sumber?: { tugasId, judul, kelas, mapel },
 *   tugas: { … field penugasan tanpa data siswa / pengumpulan / nilai }
 * }
 *
 * Yang diekspor: judul, deskripsi, instruksi, jenis, jenisPenilaian,
 * mapel/mapelLain (referensi), tpList (nama+nomor), buktiList, pengaturanPenilaian
 * (rubrik + rentang predikat), modeKelompok, kesempatan, nilaiDipakai,
 * tutupSetelahTenggat, lampiranList (metadata saja — file Storage tidak ikut).
 *
 * Yang TIDAK diekspor: id dokumen, kelas/kelasList, status/aktif/selesai/arsip,
 * dibuatOleh, jumlahPengumpulan, tenggat absolut (boleh diisi relatif di template),
 * data pengumpulan/nilai siswa.
 *
 * Impor selalu membuat tugas BARU berstatus draf di kelas+mapel target.
 * ID internal (bukti, kategori) digenerate ulang; mapping kategori↔bukti
 * memakai nama kategori.
 */

import { idBaru } from './materi'
import { sanitasiBuktiList } from './buktiTugas'
import { RENTANG_PREDIKAT_DEFAULT } from './penilaianTugas'
import type {
  BuktiTugas,
  JenisPenilaianTugas,
  JenisTugas,
  KategoriPenilaian,
  PengaturanPenilaianTugas,
  RentangPredikat,
  SumberKategori,
  TahapTugas,
  TpTugas,
  TugasInput,
  TugasLms,
} from '../types/tugas'
import { tahapValid } from '../types/tugas'

export const VERSI_EXPORT_TUGAS = 1
export const JENIS_EXPORT_TUGAS = 'tugas-lms'

/** Metadata opsional di file ekspor (tidak masuk dokumen Firestore). */
export type MetaExportTugas = {
  tugasId?: string
  judul?: string
  kelas?: string
  mapel?: string
}

/** Bentuk aman untuk serialisasi (tanpa Timestamp / FieldValue). */
export type TugasExportPayload = {
  judul: string
  deskripsi?: string
  instruksi?: string
  jenis: JenisTugas
  jenisPenilaian?: JenisPenilaianTugas
  /** Referensi saja — impor memakai mapel target UI. */
  mapel?: string
  mapelLain?: string[]
  tpList?: Array<{ nomor?: number; nama: string; mapel?: string }>
  /**
   * Jumlah hari dari hari impor (positif = ke depan).
   * null/undefined = tanpa tenggat.
   */
  tenggatHariDariSekarang?: number | null
  tutupSetelahTenggat?: boolean
  kesempatanMaks?: number
  nilaiDipakai?: 'terbaik' | 'terakhir'
  modeKelompok?: boolean
  kelompokMaxAnggota?: number
  buktiList?: Array<{
    label: string
    petunjuk?: string
    jenis?: 'foto' | 'video'
    tahap?: TahapTugas
    wajib?: boolean
    /** Nama kategori rubrik (bukan id) — dipetakan saat impor. */
    kategoriNama?: string[]
  }>
  pengaturanPenilaian?: {
    kategori?: Array<{
      nama: string
      deskripsi?: string
      bobot?: number
      mapel?: string
      tahap?: TahapTugas
      sumber?: SumberKategori
    }>
    rentangPredikat?: RentangPredikat[]
    rentangTerkunci?: boolean
    catatan?: string
  }
  /** Metadata saja; url/storagePath dikosongkan. Guru unggah ulang di target. */
  lampiranList?: Array<{
    nama: string
    jenis?: string
    keterangan?: string
    contentType?: string
    ukuran?: number
  }>
}

export type FileExportTugas = {
  versi: number
  jenis: typeof JENIS_EXPORT_TUGAS
  dieksporPada?: string
  sumber?: MetaExportTugas
  tugas: TugasExportPayload
  /** Catatan untuk guru (tidak disimpan ke Firestore). */
  _panduan?: string[]
}

export type HasilParseTugas = {
  payload: TugasExportPayload | null
  meta: MetaExportTugas
  galat: string[]
  peringatan: string[]
}

function idKat(): string {
  return `kat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

function idBukti(): string {
  return `bk-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** Template kosong yang kaya contoh + panduan. */
/**
 * Template kosong netral (bukan contoh tugas spesifik).
 * Semua field berisi placeholder yang harus diganti sebelum impor.
 * Lihat PANDUAN_AI_TUGAS_LMS_v1.0.md untuk prinsip penyusunan.
 */
export function buatTemplateTugasKosong(): FileExportTugas {
  return {
    versi: VERSI_EXPORT_TUGAS,
    jenis: JENIS_EXPORT_TUGAS,
    dieksporPada: new Date().toISOString(),
    _panduan: [
      'INI TEMPLATE KOSONG. Ganti semua placeholder [GANTI …] sebelum impor.',
      'Impor selalu membuat tugas BARU berstatus DRAF di kelas & mapel yang dipilih di UI.',
      'TP: isi nomor + nama lengkap sesuai master mapel. Sistem mencoba mencocokkan; bila tidak ketemu, nama tetap disimpan.',
      'buktiList.kategoriNama harus SAMA PERSIS (huruf besar/kecil) dengan nama di pengaturanPenilaian.kategori.',
      'Jumlah bobot kategori sebaiknya tepat 100. Sumber kategori: «bukti» (dinilai dari unggahan) atau «observasi» (dinilai guru tanpa bukti).',
      'lampiranList hanya metadata — berkas Storage tidak ikut. Unggah ulang di tab Isi tugas setelah impor.',
      'tenggatHariDariSekarang: angka hari ke depan dari hari impor (mis. 7). Hapus field atau null bila tanpa tenggat.',
      'Jenis penilaian: latihan | slm | sts | sas. Jenis tugas: mapel | proyek.',
      'tahap bukti/kategori: persiapan | proses | hasil (opsional, untuk mengelompokkan).',
      'Field _panduan dihapus otomatis saat impor; aman dibiarkan.',
      'Panduan lengkap: docs/PANDUAN_AI_TUGAS_LMS_v1.0.md (v1.1+).',
      'instruksi: UTAMAKAN TEKS POLOS (bukan HTML). Judul bagian diakhiri «:», langkah «1. 2.», tebal «**teks**». LMS (instruksiKeHtml) mengubahnya jadi h3 beraksen + daftar bernomor di tampilan siswa.',
      'Jangan membungkus instruksi dalam <p><strong>Judul:</strong>…</p> — konversi teks polos dilewati dan tampilan menjadi datar.',
      'buktiList TIDAK harus satu item per kategori rubrik. Satu bukti boleh mengisi beberapa kategori (kategoriNama berisi beberapa nama). Kategori sumber «observasi» boleh tanpa unggahan.',
      'Setiap kategori sumber «bukti» wajib muncul di kategoriNama minimal satu bukti. Jumlah bukti = minimal yang cukup untuk penilaian adil, biasanya 1–3 untuk SD.',
    ],
    tugas: {
      judul: '[GANTI] Judul tugas singkat dan jelas',
      deskripsi:
        '[GANTI opsional] Ringkasan 1–2 kalimat untuk kartu daftar tugas. Boleh dikosongkan.',
      instruksi:
        'Tujuan kegiatan:\n[GANTI] Satu–dua kalimat tujuan yang dapat dipahami siswa.\n\nPersiapan:\n[GANTI opsional] Bahan atau yang perlu disiapkan.\n\nLangkah kerja:\n1. [GANTI] Langkah pertama.\n2. [GANTI] Langkah kedua — unggah ke **[GANTI label bukti 1]**.\n3. [GANTI] Langkah ketiga — unggah ke **[GANTI label bukti 2]** bila ada.\n4. Periksa kembali hasilmu sebelum mengumpulkan.\n\nCatatan:\n[GANTI opsional] Batasan, kerja mandiri/kelompok, atau hal yang tidak perlu dilakukan.',
      jenis: 'mapel',
      jenisPenilaian: 'slm',
      mapel: '[GANTI] Nama mapel sesuai sistem (contoh: IPAS, Matematika, Bahasa Indonesia)',
      tpList: [
        {
          nomor: 1,
          nama: '[GANTI] Rumusan TP lengkap sesuai master mapel',
        },
      ],
      tenggatHariDariSekarang: 7,
      tutupSetelahTenggat: true,
      kesempatanMaks: 1,
      nilaiDipakai: 'terbaik',
      modeKelompok: false,
      kelompokMaxAnggota: 4,
      buktiList: [
        {
          label: '[GANTI] Label bukti 1 (terlihat siswa saat mengumpulkan)',
          petunjuk:
            '[GANTI] Petunjuk operasional: apa yang harus tampak di foto/video, sudut, kelengkapan.',
          jenis: 'foto',
          tahap: 'persiapan',
          wajib: true,
          kategoriNama: ['[GANTI] Nama kategori A'],
        },
        {
          label: '[GANTI] Label bukti 2',
          petunjuk: '[GANTI] Petunjuk operasional untuk bukti 2.',
          jenis: 'foto',
          tahap: 'hasil',
          wajib: true,
          kategoriNama: ['[GANTI] Nama kategori B', '[GANTI] Nama kategori C'],
        },
      ],
      pengaturanPenilaian: {
        kategori: [
          {
            nama: '[GANTI] Nama kategori A',
            deskripsi: '[GANTI] Apa yang diamati / kriteria skor penuh untuk kategori ini.',
            bobot: 30,
            tahap: 'persiapan',
            sumber: 'bukti',
          },
          {
            nama: '[GANTI] Nama kategori B',
            deskripsi: '[GANTI] Kriteria kategori B.',
            bobot: 40,
            tahap: 'hasil',
            sumber: 'bukti',
          },
          {
            nama: '[GANTI] Nama kategori C',
            deskripsi: '[GANTI] Kriteria kategori C.',
            bobot: 30,
            tahap: 'hasil',
            sumber: 'bukti',
          },
        ],
        rentangPredikat: RENTANG_PREDIKAT_DEFAULT.map((r) => ({ ...r })),
        rentangTerkunci: false,
        catatan: 'Nilai akhir = rata-rata tertimbang kategori. KKM/KKTP 70. Sesuaikan bila perlu.',
      },
      lampiranList: [
        {
          nama: '[GANTI opsional] nama-berkas.xlsx',
          jenis: 'spreadsheet',
          keterangan:
            '[GANTI] Keterangan singkat. Berkas tidak ikut impor — unggah ulang di tab Isi tugas.',
        },
      ],
    },
  }
}

/** Serialisasi satu tugas yang sudah ada → objek siap diunduh. */
export function eksporTugasKePayload(t: TugasLms): FileExportTugas {
  const kategori = t.pengaturanPenilaian?.kategori ?? []
  const idKeNama = new Map<string, string>()
  for (const k of kategori) {
    if (k.id && k.nama) idKeNama.set(k.id, k.nama.trim())
  }

  const buktiList = (t.buktiList ?? [])
    .filter((b) => b.label?.trim())
    .map((b) => {
      const item: NonNullable<TugasExportPayload['buktiList']>[number] = {
        label: b.label.trim(),
        wajib: b.wajib !== false,
      }
      if (b.petunjuk?.trim()) item.petunjuk = b.petunjuk.trim()
      if (b.jenis === 'video') item.jenis = 'video'
      else if (b.jenis === 'foto') item.jenis = 'foto'
      if (b.tahap) item.tahap = b.tahap
      if (b.kategoriIds?.length) {
        const nama = b.kategoriIds
          .map((id) => idKeNama.get(id) || id)
          .filter(Boolean)
        if (nama.length) item.kategoriNama = [...new Set(nama)]
      }
      return item
    })

  const payload: TugasExportPayload = {
    judul: t.judul,
    jenis: t.jenis === 'proyek' ? 'proyek' : 'mapel',
  }
  if (t.deskripsi?.trim()) payload.deskripsi = t.deskripsi.trim()
  if (t.instruksi?.trim()) payload.instruksi = t.instruksi.trim()
  if (t.jenisPenilaian) payload.jenisPenilaian = t.jenisPenilaian
  if (t.mapel) payload.mapel = t.mapel
  if (t.mapelLain?.length) payload.mapelLain = [...t.mapelLain]
  if (t.tpList?.length) {
    payload.tpList = t.tpList.map((tp) => {
      const o: { nomor?: number; nama: string; mapel?: string } = {
        nama: tp.nama || `TP ${tp.nomor}`,
      }
      if (typeof tp.nomor === 'number') o.nomor = tp.nomor
      if (tp.mapel) o.mapel = tp.mapel
      return o
    })
  }
  if (t.tutupSetelahTenggat === true) payload.tutupSetelahTenggat = true
  if (typeof t.kesempatanMaks === 'number') payload.kesempatanMaks = t.kesempatanMaks
  if (t.nilaiDipakai === 'terakhir' || t.nilaiDipakai === 'terbaik') {
    payload.nilaiDipakai = t.nilaiDipakai
  }
  if (t.modeKelompok === true) {
    payload.modeKelompok = true
    if (typeof t.kelompokMaxAnggota === 'number') {
      payload.kelompokMaxAnggota = t.kelompokMaxAnggota
    }
  }
  if (buktiList.length) payload.buktiList = buktiList

  if (t.pengaturanPenilaian) {
    const pp = t.pengaturanPenilaian
    payload.pengaturanPenilaian = {
      kategori: (pp.kategori ?? []).map((k) => {
        const o: NonNullable<
          NonNullable<TugasExportPayload['pengaturanPenilaian']>['kategori']
        >[number] = { nama: k.nama }
        if (k.deskripsi?.trim()) o.deskripsi = k.deskripsi.trim()
        if (typeof k.bobot === 'number') o.bobot = k.bobot
        if (k.mapel) o.mapel = k.mapel
        if (k.tahap) o.tahap = k.tahap
        if (k.sumber === 'observasi' || k.sumber === 'bukti') o.sumber = k.sumber
        return o
      }),
      rentangPredikat: (pp.rentangPredikat ?? []).map((r) => ({ ...r })),
      rentangTerkunci: pp.rentangTerkunci === true,
    }
    if (pp.catatan?.trim()) payload.pengaturanPenilaian.catatan = pp.catatan.trim()
  }

  if (t.lampiranList?.length) {
    payload.lampiranList = t.lampiranList.map((l) => {
      const o: NonNullable<TugasExportPayload['lampiranList']>[number] = {
        nama: l.nama,
      }
      if (l.jenis) o.jenis = l.jenis
      if (l.keterangan?.trim()) o.keterangan = l.keterangan.trim()
      if (l.contentType) o.contentType = l.contentType
      if (typeof l.ukuran === 'number') o.ukuran = l.ukuran
      return o
    })
  }

  return {
    versi: VERSI_EXPORT_TUGAS,
    jenis: JENIS_EXPORT_TUGAS,
    dieksporPada: new Date().toISOString(),
    sumber: {
      tugasId: t.id,
      judul: t.judul,
      kelas: t.kelas,
      mapel: t.mapel,
    },
    tugas: payload,
  }
}

/** Unduh objek sebagai file JSON. */
export function unduhJsonTugas(data: FileExportTugas, namaFile?: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  const aman =
    (namaFile || data.tugas.judul || 'template-tugas')
      .replace(/[^\w\u00C0-\u024F\s.-]/gi, '')
      .trim()
      .replace(/\s+/g, '-')
      .slice(0, 60) || 'template-tugas'
  a.download = `${aman}.json`
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

function bacaString(v: unknown, max = 2000): string {
  if (typeof v !== 'string') return ''
  return v.trim().slice(0, max)
}

function bacaJenis(v: unknown): JenisTugas {
  return v === 'proyek' ? 'proyek' : 'mapel'
}

function bacaJenisPenilaian(v: unknown): JenisPenilaianTugas | undefined {
  if (v === 'latihan' || v === 'slm' || v === 'sts' || v === 'sas') return v
  return undefined
}

/** Parse & validasi file JSON impor. */
export function parseImporTugas(raw: unknown): HasilParseTugas {
  const galat: string[] = []
  const peringatan: string[] = []
  const meta: MetaExportTugas = {}

  if (!raw || typeof raw !== 'object') {
    return { payload: null, meta, galat: ['File bukan objek JSON.'], peringatan }
  }
  const root = raw as Record<string, unknown>

  if (root.jenis !== JENIS_EXPORT_TUGAS) {
    galat.push(
      `Jenis file tidak dikenali (harus "${JENIS_EXPORT_TUGAS}"). Mungkin file ekspor materi/soal?`,
    )
  }
  const versi = typeof root.versi === 'number' ? root.versi : 0
  if (versi < 1 || versi > VERSI_EXPORT_TUGAS) {
    peringatan.push(`Versi file ${versi || '?'} — diproses sebagai versi ${VERSI_EXPORT_TUGAS}.`)
  }

  if (root.sumber && typeof root.sumber === 'object') {
    const s = root.sumber as Record<string, unknown>
    if (typeof s.tugasId === 'string') meta.tugasId = s.tugasId
    if (typeof s.judul === 'string') meta.judul = s.judul
    if (typeof s.kelas === 'string') meta.kelas = s.kelas
    if (typeof s.mapel === 'string') meta.mapel = s.mapel
  }

  const tRaw = root.tugas
  if (!tRaw || typeof tRaw !== 'object') {
    galat.push('Objek «tugas» tidak ditemukan.')
    return { payload: null, meta, galat, peringatan }
  }
  const t = tRaw as Record<string, unknown>

  const judul = bacaString(t.judul, 200)
  if (!judul) galat.push('Judul tugas wajib diisi.')

  const payload: TugasExportPayload = {
    judul: judul || '(tanpa judul)',
    jenis: bacaJenis(t.jenis),
  }

  const desk = bacaString(t.deskripsi, 2000)
  if (desk) payload.deskripsi = desk
  const ins = bacaString(t.instruksi, 50_000)
  if (ins) payload.instruksi = ins

  const jp = bacaJenisPenilaian(t.jenisPenilaian)
  if (jp) payload.jenisPenilaian = jp
  else if (t.jenisPenilaian != null) {
    peringatan.push(`jenisPenilaian «${t.jenisPenilaian}» tidak dikenali — default SLM.`)
  }

  if (typeof t.mapel === 'string' && t.mapel.trim()) payload.mapel = t.mapel.trim()
  if (Array.isArray(t.mapelLain)) {
    payload.mapelLain = t.mapelLain
      .filter((m): m is string => typeof m === 'string' && !!m.trim())
      .map((m) => m.trim())
  }

  if (Array.isArray(t.tpList)) {
    payload.tpList = t.tpList
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => {
        const nama = bacaString(x.nama, 300) || (typeof x.nomor === 'number' ? `TP ${x.nomor}` : '')
        const o: { nomor?: number; nama: string; mapel?: string } = { nama }
        if (typeof x.nomor === 'number' && Number.isFinite(x.nomor)) o.nomor = Math.trunc(x.nomor)
        if (typeof x.mapel === 'string' && x.mapel.trim()) o.mapel = x.mapel.trim()
        return o
      })
      .filter((x) => x.nama)
  }

  if (typeof t.tenggatHariDariSekarang === 'number' && Number.isFinite(t.tenggatHariDariSekarang)) {
    payload.tenggatHariDariSekarang = Math.trunc(t.tenggatHariDariSekarang)
  } else if (t.tenggatHariDariSekarang === null) {
    payload.tenggatHariDariSekarang = null
  }

  if (t.tutupSetelahTenggat === true) payload.tutupSetelahTenggat = true
  if (typeof t.kesempatanMaks === 'number' && Number.isFinite(t.kesempatanMaks)) {
    payload.kesempatanMaks = Math.max(0, Math.min(5, Math.trunc(t.kesempatanMaks)))
  }
  if (t.nilaiDipakai === 'terbaik' || t.nilaiDipakai === 'terakhir') {
    payload.nilaiDipakai = t.nilaiDipakai
  }
  if (t.modeKelompok === true) {
    payload.modeKelompok = true
    if (typeof t.kelompokMaxAnggota === 'number' && Number.isFinite(t.kelompokMaxAnggota)) {
      payload.kelompokMaxAnggota = Math.max(2, Math.min(12, Math.trunc(t.kelompokMaxAnggota)))
    }
  }

  // Bukti
  if (Array.isArray(t.buktiList)) {
    payload.buktiList = t.buktiList
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => {
        const label = bacaString(x.label, 120)
        if (!label) return null
        const item: NonNullable<TugasExportPayload['buktiList']>[number] = {
          label,
          wajib: x.wajib !== false,
        }
        const pet = bacaString(x.petunjuk, 300)
        if (pet) item.petunjuk = pet
        if (x.jenis === 'video') item.jenis = 'video'
        else item.jenis = 'foto'
        const th = tahapValid(x.tahap)
        if (th) item.tahap = th
        if (Array.isArray(x.kategoriNama)) {
          item.kategoriNama = [
            ...new Set(
              x.kategoriNama
                .filter((n): n is string => typeof n === 'string')
                .map((n) => n.trim())
                .filter(Boolean),
            ),
          ]
        }
        return item
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
    if ((payload.buktiList?.length ?? 0) > 10) {
      peringatan.push('Bukti lebih dari 10 — kelebihan akan dipotong saat disimpan.')
      payload.buktiList = payload.buktiList!.slice(0, 10)
    }
  }

  // Pengaturan penilaian
  if (t.pengaturanPenilaian && typeof t.pengaturanPenilaian === 'object') {
    const pp = t.pengaturanPenilaian as Record<string, unknown>
    const kategori = Array.isArray(pp.kategori)
      ? pp.kategori
          .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
          .map((x) => {
            const nama = bacaString(x.nama, 120)
            if (!nama) return null
            const o: NonNullable<
              NonNullable<TugasExportPayload['pengaturanPenilaian']>['kategori']
            >[number] = { nama }
            const d = bacaString(x.deskripsi, 500)
            if (d) o.deskripsi = d
            if (typeof x.bobot === 'number' && Number.isFinite(x.bobot)) o.bobot = x.bobot
            if (typeof x.mapel === 'string' && x.mapel.trim()) o.mapel = x.mapel.trim()
            const th = tahapValid(x.tahap)
            if (th) o.tahap = th
            if (x.sumber === 'observasi' || x.sumber === 'bukti') o.sumber = x.sumber
            return o
          })
          .filter((x): x is NonNullable<typeof x> => !!x)
      : []

    let rentang: RentangPredikat[] = []
    if (Array.isArray(pp.rentangPredikat) && pp.rentangPredikat.length) {
      rentang = pp.rentangPredikat
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => {
          const predikat = bacaString(x.predikat, 10)
          if (!predikat) return null
          return {
            predikat,
            min: typeof x.min === 'number' ? x.min : 0,
            max: typeof x.max === 'number' ? x.max : 100,
            ...(typeof x.keterangan === 'string' && x.keterangan.trim()
              ? { keterangan: x.keterangan.trim().slice(0, 120) }
              : {}),
          } as RentangPredikat
        })
        .filter((x): x is RentangPredikat => !!x)
    }
    if (!rentang.length) {
      rentang = RENTANG_PREDIKAT_DEFAULT.map((r) => ({ ...r }))
      peringatan.push('Rentang predikat kosong — memakai default KKM 70.')
    }

    payload.pengaturanPenilaian = {
      kategori,
      rentangPredikat: rentang,
      rentangTerkunci: pp.rentangTerkunci === true,
    }
    const cat = bacaString(pp.catatan, 1000)
    if (cat) payload.pengaturanPenilaian.catatan = cat
  }

  // Lampiran metadata
  if (Array.isArray(t.lampiranList) && t.lampiranList.length) {
    payload.lampiranList = t.lampiranList
      .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
      .map((x) => {
        const nama = bacaString(x.nama, 200)
        if (!nama) return null
        const o: NonNullable<TugasExportPayload['lampiranList']>[number] = { nama }
        if (typeof x.jenis === 'string') o.jenis = x.jenis
        if (typeof x.keterangan === 'string' && x.keterangan.trim()) {
          o.keterangan = x.keterangan.trim().slice(0, 300)
        }
        if (typeof x.contentType === 'string') o.contentType = x.contentType
        if (typeof x.ukuran === 'number') o.ukuran = x.ukuran
        return o
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
    if (payload.lampiranList.length) {
      peringatan.push(
        `${payload.lampiranList.length} lampiran (metadata saja) — unggah ulang berkas di tab Isi tugas setelah impor.`,
      )
    }
  }

  if (galat.length) return { payload: null, meta, galat, peringatan }
  return { payload, meta, galat, peringatan }
}

/**
 * Ubah payload impor → TugasInput siap `buatTugas`.
 * - status selalu draf
 * - ID kategori & bukti digenerate baru
 * - kategoriIds di bukti diisi lewat pencocokan nama
 * - tenggat dihitung dari tenggatHariDariSekarang bila ada
 * - lampiranList TIDAK ikut (hanya metadata; guru unggah ulang)
 */
export function payloadKeTugasInput(
  payload: TugasExportPayload,
  opts: {
    kelas: string
    mapel: string
    namaGuru?: string
    /** Opsional: daftar TP master mapel target untuk cocokkan id. */
    tpMaster?: Array<{ id: string; nomor: number; nama: string }>
  },
): TugasInput {
  // --- Kategori dulu (butuh map nama → id baru) ---
  const namaKeIdKat = new Map<string, string>()
  const kategoriBaru: KategoriPenilaian[] = []
  const katSrc = payload.pengaturanPenilaian?.kategori ?? []
  for (const k of katSrc) {
    const nama = k.nama.trim()
    if (!nama) continue
    const id = idKat()
    namaKeIdKat.set(nama.toLowerCase(), id)
    const item: KategoriPenilaian = { id, nama }
    if (k.deskripsi) item.deskripsi = k.deskripsi
    if (typeof k.bobot === 'number') item.bobot = k.bobot
    if (k.mapel) item.mapel = k.mapel
    if (k.tahap) item.tahap = k.tahap
    if (k.sumber) item.sumber = k.sumber
    kategoriBaru.push(item)
  }

  // --- Bukti: regenerasi id + slot, petakan kategoriNama ---
  const buktiSrc = payload.buktiList ?? []
  const buktiBaru: BuktiTugas[] = []
  let slot = 1
  for (const b of buktiSrc) {
    if (slot > 10) break
    const kategoriIds: string[] = []
    for (const nm of b.kategoriNama ?? []) {
      const id = namaKeIdKat.get(nm.toLowerCase())
      if (id) kategoriIds.push(id)
    }
    const item: BuktiTugas = {
      id: idBukti(),
      slot,
      label: b.label,
      wajib: b.wajib !== false,
    }
    if (b.petunjuk) item.petunjuk = b.petunjuk
    if (b.jenis === 'video') item.jenis = 'video'
    else item.jenis = 'foto'
    if (b.tahap) item.tahap = b.tahap
    if (kategoriIds.length) item.kategoriIds = kategoriIds
    buktiBaru.push(item)
    slot += 1
  }

  // --- TP: cocokkan ke master bila tersedia ---
  let tpList: TpTugas[] | undefined
  if (payload.tpList?.length) {
    const master = opts.tpMaster ?? []
    tpList = payload.tpList.map((tp, i) => {
      const nama = tp.nama
      let id = `tp-import-${i}-${idBaru('t').slice(-6)}`
      let nomor = typeof tp.nomor === 'number' ? tp.nomor : i + 1
      const cocok =
        master.find(
          (m) =>
            (typeof tp.nomor === 'number' && m.nomor === tp.nomor) ||
            m.nama.trim().toLowerCase() === nama.trim().toLowerCase(),
        ) || null
      if (cocok) {
        id = cocok.id
        nomor = cocok.nomor
      }
      const o: TpTugas = { id, nomor, nama: cocok?.nama || nama }
      if (tp.mapel) o.mapel = tp.mapel
      else if (opts.mapel) o.mapel = opts.mapel
      return o
    })
  }

  // --- Tenggat ---
  let tenggat: Date | null = null
  if (
    typeof payload.tenggatHariDariSekarang === 'number' &&
    Number.isFinite(payload.tenggatHariDariSekarang)
  ) {
    const d = new Date()
    d.setHours(23, 59, 0, 0)
    d.setDate(d.getDate() + payload.tenggatHariDariSekarang)
    tenggat = d
  }

  const pengaturan: PengaturanPenilaianTugas | undefined =
    kategoriBaru.length || payload.pengaturanPenilaian
      ? {
          kategori: kategoriBaru,
          rentangPredikat:
            payload.pengaturanPenilaian?.rentangPredikat?.length
              ? payload.pengaturanPenilaian.rentangPredikat
              : RENTANG_PREDIKAT_DEFAULT.map((r) => ({ ...r })),
          rentangTerkunci: payload.pengaturanPenilaian?.rentangTerkunci === true,
          ...(payload.pengaturanPenilaian?.catatan
            ? { catatan: payload.pengaturanPenilaian.catatan }
            : {}),
        }
      : undefined

  const input: TugasInput = {
    kelas: opts.kelas.trim().toUpperCase(),
    mapel: opts.mapel.trim(),
    judul: payload.judul,
    jenis: payload.jenis,
    statusTugas: 'draf',
    aktif: false,
    namaGuru: opts.namaGuru,
  }
  if (payload.deskripsi) input.deskripsi = payload.deskripsi
  if (payload.instruksi) input.instruksi = payload.instruksi
  if (payload.jenisPenilaian) input.jenisPenilaian = payload.jenisPenilaian
  if (payload.jenis === 'proyek' && payload.mapelLain?.length) {
    input.mapelLain = payload.mapelLain
  }
  if (tpList?.length) input.tpList = tpList
  if (tenggat) input.tenggat = tenggat
  if (payload.tutupSetelahTenggat === true && tenggat) {
    input.tutupSetelahTenggat = true
  }
  if (typeof payload.kesempatanMaks === 'number') {
    input.kesempatanMaks = payload.kesempatanMaks
  }
  if (payload.nilaiDipakai) input.nilaiDipakai = payload.nilaiDipakai
  if (payload.modeKelompok === true) {
    input.modeKelompok = true
    if (typeof payload.kelompokMaxAnggota === 'number') {
      input.kelompokMaxAnggota = payload.kelompokMaxAnggota
    }
  }
  if (pengaturan) input.pengaturanPenilaian = pengaturan
  if (buktiBaru.length) {
    // sanitasi ulang agar slot/id konsisten dengan aturan app
    input.buktiList = sanitasiBuktiList(buktiBaru)
  }
  // lampiranList sengaja tidak diisi — metadata saja di file

  return input
}

/** Baca file dari input[type=file] → parse. */
export async function bacaFileImporTugas(file: File): Promise<HasilParseTugas> {
  const teks = await file.text()
  let raw: unknown
  try {
    raw = JSON.parse(teks)
  } catch {
    return {
      payload: null,
      meta: {},
      galat: ['File bukan JSON valid.'],
      peringatan: [],
    }
  }
  return parseImporTugas(raw)
}
