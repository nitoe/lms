/**
 * Helper media stimulus soal (video / audio URL).
 * Hanya HTTPS; embed YouTube via youtube-nocookie.
 * ANTIREGRESI §Soal.StimulusMedia — field opsional, soal lama tanpa URL tetap valid.
 */

const RE_YOUTUBE =
  /(?:youtube\.com\/(?:watch\?(?:[^&]+&)*v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,})/i

const RE_AUDIO_EXT = /\.(mp3|ogg|wav|m4a|mpeg|aac)(\?|#|$)/i
const RE_VIDEO_EXT = /\.(mp4|webm|ogg)(\?|#|$)/i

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
  return RE_VIDEO_EXT.test(u)
}

export function adalahUrlAudio(url: string): boolean {
  const u = normalisasiUrlMedia(url)
  if (!u) return false
  if (idYoutubeDariUrl(u)) return false
  return RE_AUDIO_EXT.test(u)
}

/** URL embed aman untuk iframe YouTube (nocookie). */
export function urlEmbedYoutube(url: string): string | null {
  const id = idYoutubeDariUrl(url)
  if (!id) return null
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&modestbranding=1`
}

/** Apakah soal punya media stimulus (video/audio URL valid). */
export function punyaStimulusMedia(soal: {
  stimulusVideoUrl?: string
  stimulusAudioUrl?: string
}): boolean {
  const v = normalisasiUrlMedia(soal.stimulusVideoUrl)
  const a = normalisasiUrlMedia(soal.stimulusAudioUrl)
  return (!!v && adalahUrlVideo(v)) || (!!a && adalahUrlAudio(a))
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
