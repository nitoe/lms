import { deleteObject, getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { ringkasPerangkat } from './diagnostik'
import { storage } from './firebase'

/**
 * Video bukti tugas (ANTIREGRESI §Tugas.Video / §Tugas.Video.AiUkuran).
 *
 * Batas video HANYA dari UKURAN (ANTIREGRESI §Tugas.Video.Ukuran); tidak ada batas durasi.
 * Alur siswa: pilih video → `periksaVideo` → video mp4/webm ≤ UKURAN_LANGSUNG dipakai apa adanya;
 * selain itu `kompresVideo` (di HP: ±360p, bitrate adaptif mengarah ≤ BATAS_AI_VIDEO)
 * → unggah ke Storage `lms/pengumpulan/{tugasId}/{siswaId}_{slot}.{webm|mp4}` saat «Kumpulkan».
 * Ukuran akhir ≤ BATAS_UKURAN_VIDEO (storage); target kompresi ≤ BATAS_AI_VIDEO agar CF/AI bisa menilai.
 */

/** Ukuran akhir yang diunggah. HARUS sama dengan batas di storage.rules (`videoPengumpulanSah`). */
export const BATAS_UKURAN_VIDEO = 100 * 1024 * 1024
/**
 * Batas praktis untuk penilaian AI (Cloud Function / Gemini).
 * Sejak 2026-12-03 video > 9 MB dikirim ke Gemini lewat Files API (bukan inline), sehingga batasnya naik
 * dari 10 MB ke 60 MB (± 14 menit pada 450 kbps, ± 30 menit pada bitrate minimum). Server membatasi total
 * durasi 40 menit per analisis. ANTIREGRESI §Tugas.Video.AiUkuran.v2.
 */
export const BATAS_AI_VIDEO = 60 * 1024 * 1024
/**
 * Video mp4/webm ≤ ini dipakai apa adanya (tanpa konversi; konversi di HP berjalan real-time sepanjang durasi).
 * TIDAK lagi sama dengan BATAS_AI_VIDEO: server kini sanggup menilai berkas besar, jadi ambang ini hanya
 * soal kecepatan unggah dari HP siswa.
 */
export const UKURAN_LANGSUNG = 30 * 1024 * 1024
/** Berkas asal yang masih mau dibuka (dibaca sebagai aliran, tidak dimuat ke memori). */
const BATAS_FILE_ASAL = 2 * 1024 * 1024 * 1024
/** Resolusi sisi pendek maks. (360p cukup untuk bukti tugas + hemat bitrate). */
const SISI_PENDEK_MAKS = 360
const BITRATE_AUDIO = 48_000
const BITRATE_VIDEO_MIN = 180_000
const BITRATE_VIDEO_MAKS = 450_000
/** Target isi setelah kompres (sedikit di bawah BATAS_AI_VIDEO untuk overhead kontainer). */
const TARGET_KOMPRES_BYTE = Math.floor(BATAS_AI_VIDEO * 0.92)
const FPS = 20

/**
 * Bitrate video adaptif agar perkiraan ukuran ≈ TARGET_KOMPRES_BYTE untuk durasi `detik`.
 * Clamp ke [BITRATE_VIDEO_MIN, BITRATE_VIDEO_MAKS].
 */
export function bitrateVideoUntukDurasi(detik: number): number {
  const d = Math.max(1, detik)
  const bitsTotal = (TARGET_KOMPRES_BYTE * 8) / d
  const video = Math.floor(bitsTotal - BITRATE_AUDIO)
  return Math.max(BITRATE_VIDEO_MIN, Math.min(BITRATE_VIDEO_MAKS, video))
}

/** Perkiraan byte/detik hasil konversi (adaptif di tengah rentang + overhead). */
function bytePerDetikKonversi(detik: number): number {
  const br = bitrateVideoUntukDurasi(detik)
  return ((br + BITRATE_AUDIO) / 8) * 1.15
}
/** Unggahan video dianggap macet bila tak ada kemajuan selama ini. */
const BATAS_MACET_UNGGAH_MS = 90_000
/** Batas tunggu metadata video (OPPO/Android kadang lambat membuka berkas galeri). */
const BATAS_METADATA_MS = 25_000

export type TipeVideo = 'video/webm' | 'video/mp4'

export type VideoSiap = {
  blob: Blob
  tipe: TipeVideo
  /** Durasi detik (dari video asal). */
  durasi: number
  ukuran: number
}

/** Info berkas yang tersimpan di `lms_pengumpulan.videos[slot]`. */
export type VideoMeta = {
  path: string
  tipe: TipeVideo
  ukuran: number
  durasi: number
}

export function formatDurasi(detik: number): string {
  const d = Math.max(0, Math.round(detik))
  const m = Math.floor(d / 60)
  const s = d % 60
  return m > 0 ? `${m} mnt ${s} dtk` : `${s} dtk`
}

/** Perkiraan ukuran hasil konversi untuk video berdurasi `detik`. */
export function perkiraanUkuranKonversi(detik: number): number {
  return Math.round(detik * bytePerDetikKonversi(detik))
}

function pesanTerlaluBesar(detik: number): string {
  return (
    `Videomu (${formatDurasi(detik)}) masih ±${formatUkuran(perkiraanUkuranKonversi(detik))} setelah diperkecil, ` +
    `lebih dari batas ${formatUkuran(BATAS_AI_VIDEO)} agar bisa dinilai AI. Rekam bagian yang lebih singkat atau pilih video lain ya.`
  )
}

export function formatUkuran(byte: number): string {
  return byte >= 1024 * 1024 ? `${(byte / 1024 / 1024).toFixed(1)} MB` : `${Math.round(byte / 1024)} KB`
}

export function dukungKonversiVideo(): boolean {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    typeof AudioContext !== 'undefined'
  )
}

/**
 * Pesan saat elemen &lt;video&gt; gagal memuat metadata (sering di OPPO/Realme/Vivo dengan
 * rekaman «Efisiensi Tinggi» / HEVC, atau WebView dalam aplikasi chat).
 * Sertakan ringkas perangkat agar bisa dilacak dari foto layar (ANTIREGRESI §Kirim.Diagnostik).
 */
function pesanTakBisaDibuka(opsi?: { hevc?: boolean; ukuran?: number }): string {
  const hevc = opsi?.hevc === true
  const inti = hevc
    ? 'Video ini memakai format Efisiensi Tinggi (HEVC) yang tidak bisa dibuka di peramban HP-mu. ' +
      'Rekam ulang dengan kualitas standar (bukan Efisiensi Tinggi / High efficiency), atau kumpulkan dengan foto.'
    : 'Video ini tidak bisa dibuka di perangkatmu. Coba rekam ulang dengan kualitas standar ' +
      '(bukan Efisiensi Tinggi), buka LMS di Chrome (bukan dari aplikasi chat), atau kumpulkan dengan foto.'
  const ukuran =
    typeof opsi?.ukuran === 'number' && opsi.ukuran > 0 ? `, ${formatUkuran(opsi.ukuran)}` : ''
  return `${inti} (rincian: metadata gagal${ukuran}; ${ringkasPerangkat()})`
}

/** Alias lama untuk kompatibilitas internal; selalu pakai pesanTakBisaDibuka di titik baru. */
const PESAN_TAK_BISA_DIBUKA = pesanTakBisaDibuka()

function tungguEvent(el: HTMLMediaElement, ok: string, ms: number, pesan?: string): Promise<void> {
  const pesanGalat = pesan ?? PESAN_TAK_BISA_DIBUKA
  return new Promise((resolve, reject) => {
    const t = window.setTimeout(() => {
      bersih()
      reject(new Error(pesanGalat))
    }, ms)
    const onOk = () => {
      bersih()
      resolve()
    }
    const onErr = () => {
      bersih()
      reject(new Error(pesanGalat))
    }
    function bersih() {
      window.clearTimeout(t)
      el.removeEventListener(ok, onOk)
      el.removeEventListener('error', onErr)
    }
    el.addEventListener(ok, onOk)
    el.addEventListener('error', onErr)
  })
}

/** Siapkan elemen video agar lebih kompatibel di Android/OPPO (playsInline + muted). */
function siapkanElemenVideo(video: HTMLVideoElement, url: string, preload: 'metadata' | 'auto' = 'metadata') {
  video.playsInline = true
  video.setAttribute('playsinline', 'true')
  video.setAttribute('webkit-playsinline', 'true')
  video.muted = true
  video.preload = preload
  video.crossOrigin = 'anonymous'
  video.src = url
  try {
    video.load()
  } catch {
    /* beberapa WebView menolak load() — abaikan */
  }
}

const TIPE_DARI_EKSTENSI: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  '3gp': 'video/3gpp',
  '3gpp': 'video/3gpp',
  mkv: 'video/x-matroska',
}

/**
 * Tipe video: dari `file.type`, atau dari ekstensi bila kosong. Pemilih file Android sering memberi
 * tipe kosong untuk video yang valid (ANTIREGRESI §Kirim.Diagnostik). Kosong = bukan video.
 */
export function tipeVideoDari(file: File): string {
  if (file.type && file.type.startsWith('video/')) return file.type
  if (file.type && !file.type.startsWith('video/') && file.type !== 'application/octet-stream') return ''
  const ext = /\.([a-z0-9]+)$/i.exec(file.name || '')?.[1]?.toLowerCase() ?? ''
  return TIPE_DARI_EKSTENSI[ext] ?? ''
}

/**
 * Deteksi mp4 berkodek HEVC (H.265, kamera «efisiensi tinggi»).
 * Bisa diputar di HP native tetapi sering gagal di elemen &lt;video&gt; peramban (OPPO/Realme/Vivo)
 * dan hitam di PC guru. Penanda `hvc1`/`hev1` dibaca dari potongan 2 MB awal + 2 MB akhir
 * (moov box bisa di depan atau belakang). Tidak membatasi ukuran file agar diagnosis tetap jalan
 * saat metadata gagal (ANTIREGRESI §Tugas.Video.Opens).
 */
async function mp4Hevc(file: File): Promise<boolean> {
  const tipe = tipeVideoDari(file)
  if (tipe !== 'video/mp4' && tipe !== 'video/quicktime') return false
  const IRIS = 2 * 1024 * 1024
  try {
    const potongan =
      file.size <= 2 * IRIS ? [file] : [file.slice(0, IRIS), file.slice(Math.max(0, file.size - IRIS))]
    for (const bagian of potongan) {
      const b = new Uint8Array(await bagian.arrayBuffer())
      for (let i = 0; i + 4 <= b.length; i++) {
        if (
          b[i] === 0x68 &&
          ((b[i + 1] === 0x76 && b[i + 2] === 0x63 && b[i + 3] === 0x31) ||
            (b[i + 1] === 0x65 && b[i + 2] === 0x76 && b[i + 3] === 0x31))
        ) {
          return true
        }
      }
    }
  } catch {
    /* tak terbaca → anggap bukan HEVC */
  }
  return false
}

export type HasilPeriksa = { durasi: number; lebar: number; tinggi: number; hevc: boolean }

/** Baca durasi & ukuran gambar video. Melempar Error berbahasa siswa bila tak layak (mis. hasil konversi pasti > batas ukuran). */
export async function periksaVideo(file: File): Promise<HasilPeriksa> {
  if (!tipeVideoDari(file)) throw new Error('File yang kamu pilih bukan video.')
  if (file.size > BATAS_FILE_ASAL) {
    throw new Error(
      'Videomu terlalu besar (lebih dari 2 GB). Rekam ulang dengan kualitas lebih rendah atau lebih singkat.',
    )
  }

  // Deteksi HEVC dulu (tanpa elemen video) agar pesan galat spesifik bila metadata gagal.
  const hevcAwal = await mp4Hevc(file)
  const pesanGagal = pesanTakBisaDibuka({ hevc: hevcAwal, ukuran: file.size })

  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  siapkanElemenVideo(video, url, 'metadata')
  try {
    await tungguEvent(video, 'loadedmetadata', BATAS_METADATA_MS, pesanGagal)
    let durasi = video.duration
    if (!Number.isFinite(durasi)) {
      // Beberapa webm tanpa durasi: paksa loncat ke akhir agar browser menghitung.
      video.currentTime = 1e6
      await tungguEvent(video, 'timeupdate', 8000, pesanGagal)
      durasi = video.duration
    }
    if (!Number.isFinite(durasi) || durasi <= 0 || !video.videoWidth || !video.videoHeight) {
      throw new Error(pesanGagal)
    }
    const hevc = hevcAwal || (await mp4Hevc(file))
    // Hanya video yang HARUS dikonversi yang diperiksa perkiraan ukurannya (hemat waktu siswa:
    // tolak di awal, bukan setelah menunggu konversi sepanjang durasi video).
    const perluKonversi = file.size > UKURAN_LANGSUNG || hevc
    if (perluKonversi && perkiraanUkuranKonversi(durasi) > BATAS_AI_VIDEO) {
      throw new Error(pesanTerlaluBesar(durasi))
    }
    return { durasi, lebar: video.videoWidth, tinggi: video.videoHeight, hevc }
  } finally {
    video.removeAttribute('src')
    try {
      video.load()
    } catch {
      /* abaikan */
    }
    URL.revokeObjectURL(url)
  }
}

/** Video mp4/webm kecil dipakai apa adanya; selain itu `null` (perlu konversi). */
export function videoLangsung(file: File, durasi: number): VideoSiap | null {
  const tipeAsal = tipeVideoDari(file)
  const tipe = tipeAsal === 'video/mp4' ? 'video/mp4' : tipeAsal === 'video/webm' ? 'video/webm' : null
  if (!tipe || file.size > UKURAN_LANGSUNG) return null
  return { blob: file, tipe, durasi, ukuran: file.size }
}

function pilihMime(): string {
  const kandidat = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
  const ok = kandidat.find((m) => MediaRecorder.isTypeSupported(m))
  if (!ok) throw new Error('Perangkat ini belum bisa memperkecil video. Kumpulkan dengan foto ya.')
  return ok
}

function genap(n: number): number {
  const x = Math.max(2, Math.round(n))
  return x % 2 === 0 ? x : x + 1
}

/**
 * Perkecil video di perangkat: putar video asal ke kanvas ±360p lalu rekam ulang
 * dengan MediaRecorder (webm VP9/VP8 + Opus), bitrate adaptif agar ≈ ≤ BATAS_AI_VIDEO (60 MB).
 * Lamanya ≈ durasi video. Gagal bila halaman ditinggalkan (tab/aplikasi lain).
 * ANTIREGRESI §Tugas.Video.AiUkuran.
 */
export async function kompresVideo(
  file: File,
  onProgress: (bagian: number) => void,
): Promise<VideoSiap> {
  if (!dukungKonversiVideo()) {
    throw new Error('Perangkat ini belum bisa memperkecil video. Kumpulkan dengan foto ya.')
  }
  const mime = pilihMime()
  const hevcAwal = await mp4Hevc(file)
  const pesanGagal = pesanTakBisaDibuka({ hevc: hevcAwal, ukuran: file.size })
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  siapkanElemenVideo(video, url, 'auto')

  let ac: AudioContext | null = null
  let rec: MediaRecorder | null = null
  let stream: MediaStream | null = null
  let kunci: { release: () => Promise<void> } | null = null
  let berhenti = false

  const bersihkan = () => {
    berhenti = true
    try {
      if (rec && rec.state !== 'inactive') rec.stop()
    } catch {
      /* abaikan */
    }
    stream?.getTracks().forEach((t) => t.stop())
    void ac?.close().catch(() => undefined)
    void kunci?.release().catch(() => undefined)
    video.pause()
    video.removeAttribute('src')
    try {
      video.load()
    } catch {
      /* abaikan */
    }
    URL.revokeObjectURL(url)
  }

  try {
    await tungguEvent(video, 'loadedmetadata', BATAS_METADATA_MS, pesanGagal)
    const durasi = video.duration
    if (!Number.isFinite(durasi) || durasi <= 0) throw new Error(pesanGagal)
    if (perkiraanUkuranKonversi(durasi) > BATAS_AI_VIDEO) throw new Error(pesanTerlaluBesar(durasi))

    const bitrateVideo = bitrateVideoUntukDurasi(durasi)
    // Sisi pendek ≤ 360; jika sumber sudah lebih kecil, jangan diperbesar.
    const sisiPendek = Math.min(video.videoWidth, video.videoHeight) || SISI_PENDEK_MAKS
    const skala = Math.min(1, SISI_PENDEK_MAKS / sisiPendek)
    const lebar = genap(video.videoWidth * skala)
    const tinggi = genap(video.videoHeight * skala)
    const kanvas = document.createElement('canvas')
    kanvas.width = lebar
    kanvas.height = tinggi
    const ctx = kanvas.getContext('2d')
    if (!ctx) throw new Error(pesanGagal)

    // Suara lewat WebAudio (tidak disambung ke speaker → senyap saat konversi).
    ac = new AudioContext()
    const sumber = ac.createMediaElementSource(video)
    const tujuan = ac.createMediaStreamDestination()
    sumber.connect(tujuan)
    await ac.resume().catch(() => undefined)

    stream = new MediaStream([
      ...kanvas.captureStream(FPS).getVideoTracks(),
      ...tujuan.stream.getAudioTracks(),
    ])
    rec = new MediaRecorder(stream, {
      mimeType: mime,
      videoBitsPerSecond: bitrateVideo,
      audioBitsPerSecond: BITRATE_AUDIO,
    })
    const potongan: Blob[] = []
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) potongan.push(e.data)
    }

    try {
      const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock
      kunci = wl ? await wl.request('screen') : null
    } catch {
      kunci = null
    }

    const hasil = await new Promise<Blob>((resolve, reject) => {
      const batas = window.setTimeout(
        () => reject(new Error('Konversi terlalu lama. Coba lagi atau kumpulkan dengan foto.')),
        (durasi + 40) * 1000,
      )
      const gagal = (pesan: string) => {
        window.clearTimeout(batas)
        document.removeEventListener('visibilitychange', onTersembunyi)
        reject(new Error(pesan))
      }
      const onTersembunyi = () => {
        if (document.hidden) gagal('Konversi terhenti karena kamu meninggalkan halaman. Ulangi dan tunggu sampai selesai ya.')
      }
      document.addEventListener('visibilitychange', onTersembunyi)

      rec!.onstop = () => {
        window.clearTimeout(batas)
        document.removeEventListener('visibilitychange', onTersembunyi)
        resolve(new Blob(potongan, { type: 'video/webm' }))
      }
      rec!.onerror = () => gagal('Video gagal diperkecil. Coba lagi atau kumpulkan dengan foto.')
      video.onerror = () => gagal(pesanGagal)
      video.onended = () => {
        berhenti = true
        onProgress(1)
        try {
          rec!.stop()
        } catch {
          gagal('Video gagal diperkecil. Coba lagi.')
        }
      }

      const gambar = () => {
        if (berhenti) return
        ctx.drawImage(video, 0, 0, lebar, tinggi)
        onProgress(Math.min(0.99, video.currentTime / durasi))
        jadwal()
      }
      const jadwal = () => {
        if ('requestVideoFrameCallback' in video) {
          ;(video as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(gambar)
        } else {
          requestAnimationFrame(gambar)
        }
      }

      rec!.start(1000)
      video.play().then(jadwal).catch(() => {
        gagal('Konversi tidak bisa dimulai. Ketuk «Perkecil video» sekali lagi.')
      })
    })

    if (hasil.size < 1000) throw new Error('Video gagal diperkecil. Coba lagi atau kumpulkan dengan foto.')
    // Utamakan batas AI (10 MB): model penilaian menolak video lebih besar.
    if (hasil.size > BATAS_AI_VIDEO) {
      throw new Error(
        `Video masih ${formatUkuran(hasil.size)} setelah diperkecil (batas penilaian AI ${formatUkuran(BATAS_AI_VIDEO)}). ` +
          `Rekam bagian yang lebih singkat (sekitar ${formatDurasi(Math.max(30, Math.floor((TARGET_KOMPRES_BYTE * 8) / (BITRATE_VIDEO_MIN + BITRATE_AUDIO))))} atau kurang) lalu coba lagi.`,
      )
    }
    if (hasil.size > BATAS_UKURAN_VIDEO) {
      throw new Error(
        `Video masih ${formatUkuran(hasil.size)} setelah diperkecil, lebih dari batas ${formatUkuran(BATAS_UKURAN_VIDEO)}. Rekam bagian yang lebih singkat ya.`,
      )
    }
    return { blob: hasil, tipe: 'video/webm', durasi, ukuran: hasil.size }
  } finally {
    bersihkan()
  }
}

/* ───────────────────────── Storage ───────────────────────── */

export function pathVideoTugas(tugasId: string, siswaId: string, slot: number, tipe: TipeVideo): string {
  return `lms/pengumpulan/${tugasId}/${siswaId}_${slot}.${tipe === 'video/mp4' ? 'mp4' : 'webm'}`
}

export async function unggahVideoTugas(
  tugasId: string,
  siswaId: string,
  slot: number,
  v: VideoSiap,
  onProgress: (bagian: number) => void,
): Promise<VideoMeta> {
  const path = pathVideoTugas(tugasId, siswaId, slot, v.tipe)
  const task = uploadBytesResumable(ref(storage, path), v.blob, { contentType: v.tipe })
  await new Promise<void>((resolve, reject) => {
    // Deteksi unggahan macet: sinyal hilang membuat SDK mencoba ulang sampai ±10 menit tanpa kabar,
    // sehingga siswa melihat persen diam. Tanpa kemajuan 90 detik → batalkan dengan kode `storage/stalled`.
    let macet = 0
    const mulaiPantau = () => {
      window.clearTimeout(macet)
      macet = window.setTimeout(() => {
        task.cancel()
        reject(Object.assign(new Error('Unggahan video macet.'), { code: 'storage/stalled' }))
      }, BATAS_MACET_UNGGAH_MS)
    }
    mulaiPantau()
    task.on(
      'state_changed',
      (s) => {
        mulaiPantau()
        onProgress(s.totalBytes ? s.bytesTransferred / s.totalBytes : 0)
      },
      (e) => {
        window.clearTimeout(macet)
        reject(e)
      },
      () => {
        window.clearTimeout(macet)
        resolve()
      },
    )
  })
  return { path, tipe: v.tipe, ukuran: v.ukuran, durasi: Math.round(v.durasi) }
}

/** URL putar (siswa pemilik atau guru). Jangan disimpan/dibagikan: berisi token akses. */
export async function urlVideoTugas(path: string): Promise<string> {
  return getDownloadURL(ref(storage, path))
}

export async function hapusVideoTugas(path: string): Promise<void> {
  try {
    await deleteObject(ref(storage, path))
  } catch (e) {
    console.warn('Hapus video gagal', path, e)
  }
}

export function pathVideoAman(p: unknown): p is string {
  return typeof p === 'string' && p.startsWith('lms/pengumpulan/') && p.length <= 300
}
