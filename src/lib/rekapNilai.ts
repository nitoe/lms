/**
 * Lib Rekap Nilai — agregasi SLM/STS/SAS per TP (Tahap 2).
 * Sumber SLM: tugas (lms_nilai_tugas) + kuis jenisPenilaian=slm.
 * STS/SAS: kuis jenisPenilaian=sts|sas (biasanya satu event).
 * Bobot SLM: lms_bobot_slm (live, opsional persist).
 */
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore'
import { auth, db } from './firebase'
import { daftarTugas, daftarTugasGuru } from './tugas'
import { daftarKuis, daftarKuisDibuatOleh } from './kuis'
import { daftarNilaiTugas } from './nilaiTugas'
import {
  daftarJawabanKuis,
  ringkasPerSiswa,
  skorKe100,
} from './jawabanKuis'
import type { AppUser } from '../types/user'
import type { TugasLms } from '../types/tugas'
import type { KuisLms } from '../types/kuis'
import type {
  BobotSlmDok,
  SumberNilaiSlm,
  NilaiSiswaTp,
} from '../types/rekapNilai'
import { daftarRuangKelas } from './kelasLms'

/** Pasangan kelas×mapel yang diampu guru (dari penugasan). */
export function daftarMapelKelasGuru(profil: AppUser | null | undefined): {
  kelas: string
  mapel: string
}[] {
  const ruang = daftarRuangKelas(profil ?? null)
  const seen = new Set<string>()
  const out: { kelas: string; mapel: string }[] = []
  for (const r of ruang) {
    const k = `${r.kelas}::${r.mapel}`
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ kelas: r.kelas, mapel: r.mapel })
  }
  out.sort((a, b) => {
    const ck = a.kelas.localeCompare(b.kelas, 'id')
    if (ck !== 0) return ck
    return a.mapel.localeCompare(b.mapel, 'id')
  })
  return out
}

/** ID dokumen bobot SLM (stabil, aman untuk path Firestore). */
export function idBobotSlm(kelas: string, mapel: string, tpId: string): string {
  const mapelSlug = mapel.trim().replace(/\s+/g, '_').replace(/[\/\\#?[\]]/g, '-')
  return `${kelas.toUpperCase()}__${mapelSlug}__${tpId}`
}

/**
 * Hitung nilai akhir berbobot (bobot dalam persen atau relatif).
 * Skor null/undefined diabaikan; bobot hanya dihitung untuk sumber yang punya skor.
 * Jika tidak ada skor valid → null.
 */
export function hitungNilaiBerbobot(
  perSumber: Record<string, number | null | undefined>,
  sumber: { id: string; bobot: number }[],
): number | null {
  let sum = 0
  let totalBobot = 0
  for (const s of sumber) {
    const v = perSumber[s.id]
    if (typeof v !== 'number' || Number.isNaN(v)) continue
    const b = typeof s.bobot === 'number' && s.bobot > 0 ? s.bobot : 0
    if (b <= 0) continue
    sum += v * b
    totalBobot += b
  }
  if (totalBobot <= 0) return null
  return Math.round((sum / totalBobot) * 10) / 10
}

/** Bagi 100% merata ke n sumber (sisa pembulatan ke sumber pertama). */
export function bagiPersenMerata(n: number): number[] {
  if (n <= 0) return []
  if (n === 1) return [100]
  const base = Math.floor((100 / n) * 10) / 10
  const arr = Array.from({ length: n }, () => base)
  const total = Math.round(arr.reduce((s, x) => s + x, 0) * 10) / 10
  arr[0] = Math.round((arr[0] + (100 - total)) * 10) / 10
  return arr
}

/** Jumlah bobot persen (1 desimal). */
export function jumlahPersen(sumber: { bobot: number }[]): number {
  return Math.round(sumber.reduce((s, x) => s + (typeof x.bobot === 'number' ? x.bobot : 0), 0) * 10) / 10
}

/**
 * Konversi bobot lama (relatif, mis. semua 1) → persen.
 * Jika sudah mirip persen (jumlah ≈ 100), biarkan.
 */
export function normalisasiKePersen(bobotList: number[]): number[] {
  if (!bobotList.length) return []
  const sum = bobotList.reduce((s, x) => s + (x > 0 ? x : 0), 0)
  if (sum <= 0) return bagiPersenMerata(bobotList.length)
  // Sudah persen
  if (sum >= 99 && sum <= 101) {
    return bobotList.map((b) => Math.round(Math.max(0, b) * 10) / 10)
  }
  // Relatif → persen
  return bobotList.map((b) => {
    const v = b > 0 ? b : 0
    return Math.round((v / sum) * 1000) / 10
  })
}

/** Normalisasi nama TP: huruf kecil, spasi rapat, tanpa awalan «TP 3.». */
function normNamaTp(s: unknown): string {
  return String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/^tp\s*\d+\s*[.:)-]*\s*/, '')
}

/**
 * Tugas terhubung ke TP bila id cocok ATAU nama TP cocok (tpList sering hanya berisi nama,
 * dan TP tugas lama disimpan lewat nama).
 */
function tugasMemuatTp(t: TugasLms, tpId: string, tpNama?: string): boolean {
  const nama = tpNama ? normNamaTp(tpNama) : ''
  if (Array.isArray(t.tpList)) {
    for (const x of t.tpList) {
      if (!x) continue
      if (x.id === tpId) return true
      if (nama && normNamaTp(x.nama) === nama) return true
    }
  }
  if (t.tpId && t.tpId === tpId) return true
  const legacyNama = (t as { tpNama?: string }).tpNama
  if (nama && legacyNama && normNamaTp(legacyNama) === nama) return true
  return false
}

/**
 * Kuis menyimpan TP di `tpIds` dan `tpNamaList`; isinya bisa id TP ATAU nama TP
 * (form «Atur kuis» menyimpan nama). Cocokkan keduanya.
 */
function kuisMemuatTp(k: KuisLms, tpId: string, tpNama?: string): boolean {
  const nama = tpNama ? normNamaTp(tpNama) : ''
  const labels = [
    ...(Array.isArray(k.tpIds) ? k.tpIds : []),
    ...(Array.isArray(k.tpNamaList) ? k.tpNamaList : []),
  ]
  for (const l of labels) {
    if (l === tpId) return true
    if (nama && normNamaTp(l) === nama) return true
  }
  return false
}

function samaKelas(kelas: string, k: { kelas?: string; kelasList?: string[] }): boolean {
  const u = kelas.toUpperCase()
  if (String(k.kelas || '').toUpperCase() === u) return true
  return Array.isArray(k.kelasList) && k.kelasList.some((x) => String(x).toUpperCase() === u)
}

/**
 * Gabungkan daftar tugas/kuis dari beberapa sumber query (tanpa duplikat) lalu saring kelas.
 * Dipakai bersama oleh detail TP dan Ikhtisar TP agar deteksi sumber SELALU identik.
 */
function gabungTugasKuisSlm(
  kelasU: string,
  tugasA: TugasLms[],
  tugasB: TugasLms[],
  kuisA: KuisLms[],
  kuisB: KuisLms[],
): { tugasList: TugasLms[]; kuisList: KuisLms[] } {
  const tugasList = [...new Map([...tugasA, ...tugasB].map((t) => [t.id, t])).values()].filter((t) =>
    samaKelas(kelasU, t),
  )
  const kuisList = [...new Map([...kuisA, ...kuisB].map((k) => [k.id, k])).values()].filter((k) =>
    samaKelas(kelasU, k),
  )
  return { tugasList, kuisList }
}

/** Pilih sumber SLM satu TP dari daftar tugas/kuis yang sudah dimuat (fungsi murni). */
function pilihSumberSlm(
  tugasList: TugasLms[],
  kuisList: KuisLms[],
  tpId: string,
  tpNama?: string,
): SumberNilaiSlm[] {
  const sumber: SumberNilaiSlm[] = []

  for (const t of tugasList) {
    if (!tugasMemuatTp(t, tpId, tpNama)) continue
    // Hanya tugas SLM (default legacy tanpa field = slm). Latihan/STS/SAS tidak masuk SLM.
    const jp = (t as { jenisPenilaian?: string }).jenisPenilaian
    if (jp === 'latihan' || jp === 'sts' || jp === 'sas') continue
    sumber.push({
      id: `tugas:${t.id}`,
      jenis: 'tugas',
      sumberId: t.id,
      judul: t.judul || `Tugas ${t.id.slice(0, 6)}`,
      mapel: t.mapel,
      bobot: 0, // diisi merata di gabungSumberDenganBobot
    })
  }

  for (const k of kuisList) {
    const jenis = k.jenisPenilaian ?? 'latihan'
    if (jenis !== 'slm') continue
    if (!kuisMemuatTp(k, tpId, tpNama)) continue
    sumber.push({
      id: `kuis:${k.id}`,
      jenis: 'kuis',
      sumberId: k.id,
      judul: k.judul || `Kuis ${k.id.slice(0, 6)}`,
      mapel: k.mapel,
      bobot: 0,
    })
  }

  // Stabil: tugas dulu lalu kuis, urut judul
  sumber.sort((a, b) => {
    if (a.jenis !== b.jenis) return a.jenis === 'tugas' ? -1 : 1
    return a.judul.localeCompare(b.judul, 'id')
  })
  return sumber
}

/**
 * Temukan sumber SLM untuk satu TP: tugas yang terhubung TP + kuis jenis=slm.
 * Tidak memuat nilai — hanya metadata sumber.
 * Termasuk tugas/kuis buatan guru ini yang mapel utamanya berbeda (proyek lintas mapel)
 * dan yang TP-nya disimpan lewat nama.
 */
export async function temukanSumberSlm(
  kelas: string,
  mapel: string,
  tpId: string,
  tpNama?: string,
): Promise<SumberNilaiSlm[]> {
  const kelasU = String(kelas).toUpperCase()
  const [tugasA, tugasB, kuisA, kuisB] = await Promise.all([
    daftarTugas(kelasU, mapel).catch(() => [] as TugasLms[]),
    daftarTugasGuru([{ kelas: kelasU, mapel }]).catch(() => [] as TugasLms[]),
    daftarKuis(kelasU, mapel).catch(() => [] as KuisLms[]),
    daftarKuisDibuatOleh().catch(() => [] as KuisLms[]),
  ])
  const { tugasList, kuisList } = gabungTugasKuisSlm(kelasU, tugasA, tugasB, kuisA, kuisB)
  return pilihSumberSlm(tugasList, kuisList, tpId, tpNama)
}

/** Muat dokumen bobot SLM; null jika belum ada. */
export async function muatBobotSlm(
  kelas: string,
  mapel: string,
  tpId: string,
): Promise<BobotSlmDok | null> {
  const id = idBobotSlm(kelas, mapel, tpId)
  try {
    const snap = await getDoc(doc(db, 'lms_bobot_slm', id))
    if (!snap.exists()) return null
    const d = snap.data()
    const sumberRaw = Array.isArray(d.sumber) ? d.sumber : []
    const sumber: SumberNilaiSlm[] = sumberRaw
      .filter((x: unknown) => x && typeof x === 'object')
      .map((x: Record<string, unknown>): SumberNilaiSlm => {
        const jenis: SumberNilaiSlm['jenis'] = x.jenis === 'kuis' ? 'kuis' : 'tugas'
        return {
          id: String(x.id || ''),
          jenis,
          sumberId: String(x.sumberId || ''),
          judul: String(x.judul || ''),
          bobot: typeof x.bobot === 'number' && x.bobot > 0 ? x.bobot : 1,
        }
      })
      .filter((s) => s.id)
    return {
      id: snap.id,
      kelas: String(d.kelas || kelas),
      mapel: String(d.mapel || mapel),
      tpId: String(d.tpId || tpId),
      tpNomor: typeof d.tpNomor === 'number' ? d.tpNomor : undefined,
      tpNama: typeof d.tpNama === 'string' ? d.tpNama : undefined,
      sumber,
      diubahOleh: typeof d.diubahOleh === 'string' ? d.diubahOleh : undefined,
      updatedAt: d.updatedAt,
      createdAt: d.createdAt,
    }
  } catch (e) {
    console.warn('muatBobotSlm gagal:', e)
    return null
  }
}

/**
 * Gabungkan sumber terdeteksi + bobot tersimpan (persen).
 * Sumber baru / tanpa data: bagi 100% merata.
 * Bobot lama relatif (jumlah ≠ 100) dikonversi ke persen.
 */
export function gabungSumberDenganBobot(
  terdeteksi: SumberNilaiSlm[],
  tersimpan: BobotSlmDok | null,
): SumberNilaiSlm[] {
  if (!terdeteksi.length) return []

  const mapBobot = new Map<string, number>()
  if (tersimpan?.sumber) {
    for (const s of tersimpan.sumber) {
      if (s.id && typeof s.bobot === 'number' && s.bobot > 0) {
        mapBobot.set(s.id, s.bobot)
      }
    }
  }

  const punyaSemua = terdeteksi.every((s) => mapBobot.has(s.id))
  if (punyaSemua) {
    const mentah = terdeteksi.map((s) => mapBobot.get(s.id) ?? 0)
    const persen = normalisasiKePersen(mentah)
    return terdeteksi.map((s, i) => ({ ...s, bobot: persen[i] ?? 0 }))
  }

  // Ada sumber baru: bagi merata 100%
  const merata = bagiPersenMerata(terdeteksi.length)
  return terdeteksi.map((s, i) => ({ ...s, bobot: merata[i] ?? 0 }))
}

/** Simpan pengaturan bobot SLM. */
export async function simpanBobotSlm(input: {
  kelas: string
  mapel: string
  tpId: string
  tpNomor?: number
  tpNama?: string
  sumber: SumberNilaiSlm[]
}): Promise<void> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Belum masuk.')
  const id = idBobotSlm(input.kelas, input.mapel, input.tpId)
  const ref = doc(db, 'lms_bobot_slm', id)
  const payload: Record<string, unknown> = {
    kelas: String(input.kelas).toUpperCase(),
    mapel: input.mapel,
    tpId: input.tpId,
    sumber: input.sumber.map((s) => ({
      id: s.id,
      jenis: s.jenis,
      sumberId: s.sumberId,
      judul: s.judul,
      bobot:
        typeof s.bobot === 'number' && Number.isFinite(s.bobot)
          ? Math.round(Math.max(0, Math.min(100, s.bobot)) * 10) / 10
          : 0,
    })),
    diubahOleh: uid,
    updatedAt: serverTimestamp(),
  }
  if (typeof input.tpNomor === 'number') payload.tpNomor = input.tpNomor
  if (input.tpNama) payload.tpNama = input.tpNama

  const existing = await getDoc(ref)
  if (!existing.exists()) {
    payload.createdAt = serverTimestamp()
  }
  await setDoc(ref, payload, { merge: true })
}

/**
 * Muat nilai per sumber SLM untuk semua siswa (map: sumberId → siswaId → skor 0–100).
 */
export async function muatNilaiPerSumberSlm(
  kelas: string,
  mapel: string,
  sumber: SumberNilaiSlm[],
): Promise<Record<string, Record<string, number | null>>> {
  const kelasU = String(kelas).toUpperCase()
  const out: Record<string, Record<string, number | null>> = {}

  await Promise.all(
    sumber.map(async (s) => {
      const perSiswa: Record<string, number | null> = {}
      try {
        if (s.jenis === 'tugas') {
          // Nilai tugas tersimpan per kelas+mapel tempat guru menilai; tugas proyek lintas mapel
          // bisa tersimpan di mapel sumber ATAU mapel layar → baca keduanya dan gabungkan.
          const mapelKandidat = [...new Set([s.mapel || mapel, mapel])]
          for (const m of mapelKandidat) {
            const list = await daftarNilaiTugas(s.sumberId, kelasU, m).catch(() => [])
            for (const n of list) {
              if (!n.siswaId) continue
              const v = typeof n.nilai === 'number' && !Number.isNaN(n.nilai) ? n.nilai : null
              if (perSiswa[n.siswaId] == null) perSiswa[n.siswaId] = v
            }
          }
        } else {
          const jawaban = await daftarJawabanKuis(s.sumberId, kelasU, mapel)
          const ringkas = ringkasPerSiswa(jawaban)
          for (const j of ringkas) {
            const key = j.siswaId || j.siswaUid
            if (!key) continue
            perSiswa[key] = skorKe100(j.skorOtomatis, j.totalPoin)
          }
        }
      } catch (e) {
        console.warn(`muat nilai sumber ${s.id}:`, e)
      }
      out[s.id] = perSiswa
    }),
  )
  return out
}

/** Bangun baris nilai siswa untuk tabel SLM. */
export function bangunNilaiSlmSiswa(
  siswa: { id: string; nama: string }[],
  sumber: SumberNilaiSlm[],
  nilaiPerSumber: Record<string, Record<string, number | null>>,
): NilaiSiswaTp[] {
  return siswa.map((s) => {
    const perSumber: Record<string, number | null> = {}
    for (const src of sumber) {
      const v = nilaiPerSumber[src.id]?.[s.id]
      perSumber[src.id] = typeof v === 'number' ? v : null
    }
    return {
      siswaId: s.id,
      siswaNama: s.nama,
      perSumber,
      nilaiAkhir: hitungNilaiBerbobot(perSumber, sumber),
    }
  })
}

/** Pilih sumber STS/SAS satu TP dari daftar kuis/tugas yang sudah dimuat (fungsi murni). */
function pilihSumberStsSas(
  kuisList: KuisLms[],
  tugasList: TugasLms[],
  tpId: string,
  jenis: 'sts' | 'sas',
  tpNama?: string,
): SumberNilaiSlm[] {
  const sumber: SumberNilaiSlm[] = []

  for (const k of kuisList) {
    if ((k.jenisPenilaian ?? 'latihan') !== jenis) continue
    const punyaTp = (k.tpIds?.length ?? 0) > 0 || (k.tpNamaList?.length ?? 0) > 0
    if (punyaTp && !kuisMemuatTp(k, tpId, tpNama)) continue
    sumber.push({
      id: `kuis:${k.id}`,
      jenis: 'kuis',
      sumberId: k.id,
      judul: k.judul || `Kuis ${jenis.toUpperCase()}`,
      bobot: 100,
    })
  }

  for (const t of tugasList) {
    if ((t as { jenisPenilaian?: string }).jenisPenilaian !== jenis) continue
    if (!tugasMemuatTp(t, tpId, tpNama)) continue
    sumber.push({
      id: `tugas:${t.id}`,
      jenis: 'tugas',
      sumberId: t.id,
      mapel: t.mapel,
      judul: t.judul || `Tugas ${jenis.toUpperCase()}`,
      bobot: 100,
    })
  }

  return sumber.sort((a, b) => a.judul.localeCompare(b.judul, 'id'))
}

/**
 * Temukan kuis STS atau SAS yang terhubung ke TP (atau semua STS/SAS mapel×kelas
 * jika kuis multi-TP / tanpa filter ketat — prioritaskan yang memuat tpId).
 */
export async function temukanSumberStsSas(
  kelas: string,
  mapel: string,
  tpId: string,
  jenis: 'sts' | 'sas',
  tpNama?: string,
): Promise<SumberNilaiSlm[]> {
  const kelasU = String(kelas).toUpperCase()
  const [kuisList, tugasList] = await Promise.all([
    daftarKuis(kelasU, mapel).catch(() => [] as KuisLms[]),
    daftarTugas(kelasU, mapel).catch(() => [] as TugasLms[]),
  ])
  return pilihSumberStsSas(kuisList, tugasList, tpId, jenis, tpNama)
}

/**
 * Nilai STS/SAS per siswa. Jika banyak sumber, rata-rata sederhana
 * (biasanya hanya satu event).
 */
export async function muatNilaiStsSas(
  kelas: string,
  mapel: string,
  sumber: SumberNilaiSlm[],
  siswa: { id: string; nama: string }[],
): Promise<NilaiSiswaTp[]> {
  if (!sumber.length) {
    return siswa.map((s) => ({
      siswaId: s.id,
      siswaNama: s.nama,
      nilaiAkhir: null,
    }))
  }
  const nilaiPerSumber = await muatNilaiPerSumberSlm(kelas, mapel, sumber)
  // Rata-rata sederhana antar sumber (bobot sama)
  const sumberRata = sumber.map((s) => ({ ...s, bobot: 1 }))
  return bangunNilaiSlmSiswa(siswa, sumberRata, nilaiPerSumber)
}

export type RingkasRekapTp = {
  tpId: string
  tpNomor?: number
  tpNama?: string
  nilaiSlm: number | null
  nilaiSts: number | null
  nilaiSas: number | null
}

// ───────────────────────── Ikhtisar semua TP (penanda TP bernilai) ─────────────────────────

/** Ringkasan satu jenis (SLM/STS/SAS) pada satu TP. */
export type RingkasJenisTp = {
  /** Jumlah sumber (tugas/kuis) yang terhubung ke TP untuk jenis ini. */
  jumlahSumber: number
  /** Siswa yang sudah punya nilai akhir (angka). */
  terisi: number
  /** Jumlah siswa pada roster kelas. */
  total: number
  /** Rata-rata nilai akhir siswa yang terisi (1 desimal); null jika belum ada nilai. */
  rata: number | null
}

/** Ikhtisar satu TP: tiga jenis penilaian sekaligus. */
export type IkhtisarTp = {
  tpId: string
  slm: RingkasJenisTp
  sts: RingkasJenisTp
  sas: RingkasJenisTp
  /** false = baru tahu ada/tidaknya sumber; nilai belum dihitung. */
  nilaiDimuat: boolean
}

/** Ringkas daftar nilai akhir siswa menjadi RingkasJenisTp (logika sama dengan tabel detail). */
export function ringkasJenisDariNilai(
  jumlahSumber: number,
  nilai: NilaiSiswaTp[] | null,
  totalSiswa?: number,
): RingkasJenisTp {
  const total = typeof totalSiswa === 'number' ? totalSiswa : (nilai?.length ?? 0)
  const angka = (nilai ?? [])
    .map((r) => r.nilaiAkhir)
    .filter((n): n is number => typeof n === 'number' && !Number.isNaN(n))
  if (!angka.length) return { jumlahSumber, terisi: 0, total, rata: null }
  const sum = angka.reduce((a, b) => a + b, 0)
  return {
    jumlahSumber,
    terisi: angka.length,
    total,
    rata: Math.round((sum / angka.length) * 10) / 10,
  }
}

/** Jalankan fn untuk semua item dengan paralelisme terbatas (hemat kuota Firestore). */
async function jalankanBerbatas<T>(
  items: T[],
  batas: number,
  fn: (x: T) => Promise<void>,
  batal?: () => boolean,
): Promise<void> {
  let idx = 0
  const pekerja = Array.from({ length: Math.max(1, Math.min(batas, items.length)) }, async () => {
    while (idx < items.length) {
      if (batal?.()) return
      const x = items[idx++]
      await fn(x)
    }
  })
  await Promise.all(pekerja)
}

/**
 * Muat ikhtisar SEMUA TP satu mapel×kelas dalam dua tahap:
 * 1) daftar tugas/kuis dimuat SEKALI lalu sumber tiap TP dipilih lewat fungsi murni yang sama dengan
 *    detail TP (cepat → penanda «ada sumber» muncul lebih dulu, lewat onSebagian);
 * 2) bobot SLM per TP + nilai tiap sumber unik dimuat (paralel terbatas) → rata-rata & jumlah terisi.
 * Hasil akhir identik dengan angka di tab detail karena memakai fungsi hitung yang sama.
 */
export async function muatIkhtisarTp(input: {
  kelas: string
  mapel: string
  tpList: { id: string; namaTp?: string }[]
  siswa: { id: string; nama: string }[]
  onSebagian?: (hasil: Record<string, IkhtisarTp>) => void
  batal?: () => boolean
}): Promise<Record<string, IkhtisarTp>> {
  const { kelas, mapel, tpList, siswa, onSebagian, batal } = input
  const kelasU = String(kelas).toUpperCase()
  const totalSiswa = siswa.length

  const [tugasA, tugasB, kuisA, kuisB] = await Promise.all([
    daftarTugas(kelasU, mapel).catch(() => [] as TugasLms[]),
    daftarTugasGuru([{ kelas: kelasU, mapel }]).catch(() => [] as TugasLms[]),
    daftarKuis(kelasU, mapel).catch(() => [] as KuisLms[]),
    daftarKuisDibuatOleh().catch(() => [] as KuisLms[]),
  ])
  const { tugasList, kuisList } = gabungTugasKuisSlm(kelasU, tugasA, tugasB, kuisA, kuisB)

  const sumberTp = new Map<
    string,
    { slm: SumberNilaiSlm[]; sts: SumberNilaiSlm[]; sas: SumberNilaiSlm[] }
  >()
  const hasil: Record<string, IkhtisarTp> = {}
  const kosong = (n: number): RingkasJenisTp => ({ jumlahSumber: n, terisi: 0, total: totalSiswa, rata: null })

  for (const tp of tpList) {
    const slm = pilihSumberSlm(tugasList, kuisList, tp.id, tp.namaTp)
    // STS/SAS memakai daftar mapel×kelas saja (sama dengan temukanSumberStsSas).
    const sts = pilihSumberStsSas(kuisA, tugasA, tp.id, 'sts', tp.namaTp)
    const sas = pilihSumberStsSas(kuisA, tugasA, tp.id, 'sas', tp.namaTp)
    sumberTp.set(tp.id, { slm, sts, sas })
    hasil[tp.id] = {
      tpId: tp.id,
      slm: kosong(slm.length),
      sts: kosong(sts.length),
      sas: kosong(sas.length),
      nilaiDimuat: false,
    }
  }
  if (batal?.()) return hasil
  onSebagian?.({ ...hasil })

  // Tahap 2a: bobot SLM per TP (hanya TP yang punya sumber SLM).
  const bobotTp = new Map<string, BobotSlmDok | null>()
  await jalankanBerbatas(
    tpList.filter((tp) => (sumberTp.get(tp.id)?.slm.length ?? 0) > 0),
    4,
    async (tp) => {
      bobotTp.set(tp.id, await muatBobotSlm(kelasU, mapel, tp.id))
    },
    batal,
  )
  if (batal?.()) return hasil

  // Tahap 2b: nilai tiap sumber UNIK (satu tugas/kuis bisa terhubung ke banyak TP).
  const unik = new Map<string, SumberNilaiSlm>()
  for (const v of sumberTp.values()) {
    for (const s of [...v.slm, ...v.sts, ...v.sas]) if (!unik.has(s.id)) unik.set(s.id, s)
  }
  const nilaiPerSumber: Record<string, Record<string, number | null>> = {}
  await jalankanBerbatas(
    [...unik.values()],
    4,
    async (s) => {
      const part = await muatNilaiPerSumberSlm(kelasU, mapel, [s])
      nilaiPerSumber[s.id] = part[s.id] ?? {}
    },
    batal,
  )
  if (batal?.()) return hasil

  for (const tp of tpList) {
    const v = sumberTp.get(tp.id)
    if (!v) continue
    const roster = siswa.map((x) => ({ id: x.id, nama: x.nama }))

    const slmBerbobot = gabungSumberDenganBobot(v.slm, bobotTp.get(tp.id) ?? null)
    const nilaiSlm = slmBerbobot.length
      ? bangunNilaiSlmSiswa(roster, slmBerbobot, nilaiPerSumber)
      : null
    const rataSederhana = (src: SumberNilaiSlm[]) =>
      src.length
        ? bangunNilaiSlmSiswa(
            roster,
            src.map((s) => ({ ...s, bobot: 1 })),
            nilaiPerSumber,
          )
        : null

    hasil[tp.id] = {
      tpId: tp.id,
      slm: ringkasJenisDariNilai(v.slm.length, nilaiSlm, totalSiswa),
      sts: ringkasJenisDariNilai(v.sts.length, rataSederhana(v.sts), totalSiswa),
      sas: ringkasJenisDariNilai(v.sas.length, rataSederhana(v.sas), totalSiswa),
      nilaiDimuat: true,
    }
  }
  return hasil
}
