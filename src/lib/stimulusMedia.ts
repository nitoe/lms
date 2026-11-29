/**
 * Helper media stimulus soal (video / audio URL + unggah file).
 * Hanya HTTPS; embed YouTube via youtube-nocookie.
 * ANTIREGRESI §Soal.StimulusMedia — field opsional, soal lama tanpa URL tetap valid.
 * ANTIREGRESI §Soal.StimulusMedia.Upload — unggah file → Storage → download URL di field yang sama.
 */

import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage'
import { auth, storage } from './firebase'

const RE_YOUTUBE =
  /(?:youtube\.com\/(?:watch\?(?:[^&]+&)*v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i

const RE_AUDIO_EXT = /\.(mp3|ogg|wav|m4a|mpeg|aac)(\?|#|$)/i
const RE_VIDEO_EXT = /\.(mp4|webm|ogg)(\?|#|$)/i

/** Batas ukuran unggah (harus selaras storage.rules). */
export const BATAS_VIDEO_STIMULUS = 50 * 1024 * 1024
export const BATAS_AUDIO_STIMULUS = 20 * 1024 * 1024
/** Maksimal jumlah file/URL audio per soal (stimulus multi). */
export const BATAS_AUDIO_STIMULUS_JUMLAH = 5

const MIME_VIDEO = new Set(['video/mp4', 'video/webm'])
const MIME_AUDIO = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
  'audio/webm',
])

/** Ambil ID YouTube dari URL, atau null. */
export function idYoutubeDariUrl(url: string): string | null {
  const u = String(url || '').trim()
  if (!u) return null
  const m = u.match(RE_YOUTUBE)
  return m?.[1] || null
}

export function normalisasiUrlMedia(url: string | undefined | null): string {
  const u = String(url || '').trim()
  if (!u) return ''
  try {
    const parsed = new URL(u)
    if (parsed.protocol !== 'https:') return ''
    return parsed.toString()
  } catch {
    return ''
  }
}

export function adalahUrlVideo(url: string): boolean {
  const u = normalisasiUrlMedia(url)
  if (!u) return false
  if (idYoutubeDariUrl(u)) return true
  // Firebase Storage download URL sering tanpa ekstensi di path; izinkan host firebasestorage.
  if (/firebasestorage\.googleapis\.com/i.test(u) || /storage\.googleapis\.com/i.test(u)) {
    return true // tipe ditentukan saat unggah; player native akan gagal jika bukan video
  }
  return RE_VIDEO_EXT.test(u)
}

export function adalahUrlAudio(url: string): boolean {
  const u = normalisasiUrlMedia(url)
  if (!u) return false
  if (idYoutubeDariUrl(u)) return false
  if (/firebasestorage\.googleapis\.com/i.test(u) || /storage\.googleapis\.com/i.test(u)) {
    return true
  }
  return RE_AUDIO_EXT.test(u)
}

/** URL embed aman untuk iframe YouTube (nocookie). */
export function urlEmbedYoutube(url: string): string | null {
  const id = idYoutubeDariUrl(url)
  if (!id) return null
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`
}

/**
 * Gabungkan stimulusAudioUrl (lama) + stimulusAudioUrls (baru), dedupe, valid HTTPS audio.
 * Urutan: single dulu (bila belum ada di array), lalu isi array.
 */
export function daftarAudioStimulus(soal: {
  stimulusAudioUrl?: string
  stimulusAudioUrls?: string[]
}): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw: string | undefined | null) => {
    const u = normalisasiUrlMedia(raw)
    if (!u || !adalahUrlAudio(u) || seen.has(u)) return
    seen.add(u)
    out.push(u)
  }
  push(soal.stimulusAudioUrl)
  if (Array.isArray(soal.stimulusAudioUrls)) {
    for (const u of soal.stimulusAudioUrls) push(u)
  }
  return out.slice(0, BATAS_AUDIO_STIMULUS_JUMLAH)
}

/**
 * Tulis daftar audio ke field soal: array + single (item pertama) untuk kompatibilitas.
 * Array kosong → hapus kedua field.
 */
export function tulisAudioStimulus(
  urls: string[],
): { stimulusAudioUrl?: string; stimulusAudioUrls?: string[] } {
  const bersih = urls
    .map((u) => normalisasiUrlMedia(u))
    .filter((u) => !!u && adalahUrlAudio(u))
  const uniq: string[] = []
  const seen = new Set<string>()
  for (const u of bersih) {
    if (seen.has(u)) continue
    seen.add(u)
    uniq.push(u)
    if (uniq.length >= BATAS_AUDIO_STIMULUS_JUMLAH) break
  }
  if (uniq.length === 0) {
    return { stimulusAudioUrl: undefined, stimulusAudioUrls: undefined }
  }
  return {
    stimulusAudioUrl: uniq[0],
    stimulusAudioUrls: uniq,
  }
}

/** Apakah soal punya media stimulus (video/audio URL valid). */
export function punyaStimulusMedia(soal: {
  stimulusVideoUrl?: string
  stimulusAudioUrl?: string
  stimulusAudioUrls?: string[]
}): boolean {
  const v = normalisasiUrlMedia(soal.stimulusVideoUrl)
  const audios = daftarAudioStimulus(soal)
  return (!!v && adalahUrlVideo(v)) || audios.length > 0
}

export function formatUkuranStimulus(byte: number): string {
  return byte >= 1024 * 1024
    ? `${(byte / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(byte / 1024))} KB`
}

function namaAman(nama: string): string {
  return String(nama || 'media')
    .replace(/[^\w.\-()+ ]+/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 80)
}

function ekstensiDariMime(mime: string, fallback: string): string {
  const map: Record<string, string> = {
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/x-m4a': 'm4a',
    'audio/m4a': 'm4a',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/aac': 'aac',
    'audio/webm': 'webm',
  }
  return map[mime] || fallback
}

function tebakMime(file: File, jenis: 'video' | 'audio'): string {
  const t = (file.type || '').toLowerCase().trim()
  if (jenis === 'video' && MIME_VIDEO.has(t)) return t
  if (jenis === 'audio' && MIME_AUDIO.has(t)) return t
  // Fallback dari ekstensi nama file (beberapa OS mengirim type kosong).
  const n = file.name.toLowerCase()
  if (jenis === 'video') {
    if (n.endsWith('.webm')) return 'video/webm'
    return 'video/mp4'
  }
  if (n.endsWith('.ogg')) return 'audio/ogg'
  if (n.endsWith('.wav')) return 'audio/wav'
  if (n.endsWith('.m4a') || n.endsWith('.mp4')) return 'audio/mp4'
  if (n.endsWith('.aac')) return 'audio/aac'
  if (n.endsWith('.webm')) return 'audio/webm'
  return 'audio/mpeg'
}

export type ProgressUnggah = (persen: number) => void

/**
 * Unggah video stimulus ke Storage `lms/stimulus/{uid}/…`.
 * Mengembalikan download URL HTTPS untuk disimpan di `stimulusVideoUrl`.
 */
export async function unggahStimulusVideo(
  file: File,
  onProgress?: ProgressUnggah,
): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')
  if (!file || file.size <= 0) throw new Error('Berkas video kosong.')
  if (file.size > BATAS_VIDEO_STIMULUS) {
    throw new Error(
      `Video terlalu besar (${formatUkuranStimulus(file.size)}). Batas ${formatUkuranStimulus(BATAS_VIDEO_STIMULUS)}.`,
    )
  }
  const mime = tebakMime(file, 'video')
  if (!MIME_VIDEO.has(mime) && !file.type.startsWith('video/')) {
    throw new Error('Format video tidak didukung. Gunakan MP4 atau WebM.')
  }
  if (mime !== 'video/mp4' && mime !== 'video/webm') {
    throw new Error('Format video tidak didukung. Gunakan MP4 atau WebM.')
  }

  const ts = Date.now()
  const base = namaAman(file.name.replace(/\.[^.]+$/, '') || 'video')
  const ekst = ekstensiDariMime(mime, 'mp4')
  const path = `lms/stimulus/${uid}/${ts}_${base}.${ekst}`
  const storageRef = ref(storage, path)

  const task = uploadBytesResumable(storageRef, file, {
    contentType: mime,
    cacheControl: 'public,max-age=31536000',
  })

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (onProgress && snap.totalBytes > 0) {
          onProgress(Math.min(99, Math.round((snap.bytesTransferred / snap.totalBytes) * 100)))
        }
      },
      (err) => reject(err),
      () => resolve(),
    )
  })

  onProgress?.(100)
  const url = await getDownloadURL(task.snapshot.ref)
  return url
}

/**
 * Unggah audio stimulus ke Storage `lms/stimulus/{uid}/…`.
 * Mengembalikan download URL HTTPS untuk disimpan di `stimulusAudioUrl`.
 */
export async function unggahStimulusAudio(
  file: File,
  onProgress?: ProgressUnggah,
): Promise<string> {
  const uid = auth.currentUser?.uid
  if (!uid) throw new Error('Anda harus masuk terlebih dahulu.')
  if (!file || file.size <= 0) throw new Error('Berkas audio kosong.')
  if (file.size > BATAS_AUDIO_STIMULUS) {
    throw new Error(
      `Audio terlalu besar (${formatUkuranStimulus(file.size)}). Batas ${formatUkuranStimulus(BATAS_AUDIO_STIMULUS)}.`,
    )
  }
  const mime = tebakMime(file, 'audio')
  if (!MIME_AUDIO.has(mime) && !file.type.startsWith('audio/')) {
    throw new Error('Format audio tidak didukung. Gunakan MP3, M4A, OGG, atau WAV.')
  }
  if (!MIME_AUDIO.has(mime)) {
    throw new Error('Format audio tidak didukung. Gunakan MP3, M4A, OGG, atau WAV.')
  }

  const ts = Date.now()
  const base = namaAman(file.name.replace(/\.[^.]+$/, '') || 'audio')
  const ekst = ekstensiDariMime(mime, 'mp3')
  const path = `lms/stimulus/${uid}/${ts}_${base}.${ekst}`
  const storageRef = ref(storage, path)

  const task = uploadBytesResumable(storageRef, file, {
    contentType: mime,
    cacheControl: 'public,max-age=31536000',
  })

  await new Promise<void>((resolve, reject) => {
    task.on(
      'state_changed',
      (snap) => {
        if (onProgress && snap.totalBytes > 0) {
          onProgress(Math.min(99, Math.round((snap.bytesTransferred / snap.totalBytes) * 100)))
        }
      },
      (err) => reject(err),
      () => resolve(),
    )
  })

  onProgress?.(100)
  const url = await getDownloadURL(task.snapshot.ref)
  return url
}

/**
 * Usulan indikator dari isi soal (tanpa AI / tanpa jaringan).
 * Pola kisi-kisi: «Disajikan …, peserta didik dapat …».
 */
export function usulkanIndikatorDariSoal(soal: {
  tipe: string
  teks?: string
  stimulus?: string
}): string {
  const potong = (s: string, n: number) => {
    const t = s.replace(/\s+/g, ' ').trim()
    if (t.length <= n) return t
    return t.slice(0, n - 1).trimEnd() + '…'
  }
  const strip = (html: string | undefined) =>
    String(html || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/\s+/g, ' ')
      .trim()

  const teks = potong(strip(soal.teks), 90)
  const stim = potong(strip(soal.stimulus), 60)
  const bahan = stim
    ? `Disajikan bacaan/stimulus tentang «${stim}»`
    : teks
      ? `Disajikan soal tentang «${teks}»`
      : 'Disajikan soal'

  const aksi: Record<string, string> = {
    pg: 'memilih jawaban yang benar',
    pgk: 'memilih semua jawaban yang benar',
    bs: 'menentukan pernyataan benar atau salah',
    jodoh: 'menjodohkan pasangan yang sesuai',
    isian: 'menuliskan jawaban singkat yang tepat',
    uraian: 'menjelaskan jawaban dengan runtut',
  }
  const verb = aksi[soal.tipe] || 'menjawab soal dengan tepat'
  return `${bahan}, peserta didik dapat ${verb}.`.slice(0, 300)
}
