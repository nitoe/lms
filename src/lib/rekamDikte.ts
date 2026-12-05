/**
 * Rekam dikte utuh (MediaRecorder) + konversi ke WAV 16 kHz mono untuk transkripsi AI.
 * ANTIREGRESI §Offline.InputSuara.v2:
 *  - rekaman TIDAK putus antar-kalimat (tidak ada celah restart seperti Web Speech);
 *  - kirim WAV (format yang pasti didukung Gemini), bukan webm/opus mentah;
 *  - rekaman senyap (puncak level sangat kecil) TIDAK dikirim ke server.
 */

export const MAKS_DETIK_REKAM = 90
/**
 * Di bawah ini dianggap tidak ada suara (skala 0–1, puncak amplitudo SINYAL TERDEKODE). Diukur dari hasil
 * dekode, BUKAN dari meter level: AudioContext bisa «suspended» (mis. Safari/iOS) sehingga meter selalu 0 dan
 * rekaman bagus keliru ditolak. Meter hanya kosmetik. ANTIREGRESI §Offline.InputSuara.v2.
 */
export const AMBANG_SUARA = 0.01
export const MIN_DETIK_REKAM = 0.7

export function rekamDidukung(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia
  )
}

function pilihMime(): string | undefined {
  const kandidat = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ]
  for (const m of kandidat) {
    try {
      if (MediaRecorder.isTypeSupported(m)) return m
    } catch {
      /* ignore */
    }
  }
  return undefined
}

type KonstruktorAudioContext = typeof AudioContext

function ctorAudioContext(): KonstruktorAudioContext | null {
  const w = window as unknown as {
    AudioContext?: KonstruktorAudioContext
    webkitAudioContext?: KonstruktorAudioContext
  }
  return w.AudioContext || w.webkitAudioContext || null
}

export type HasilRekam = {
  blob: Blob
  /** MIME tanpa parameter codec, mis. audio/webm */
  mime: string
  durasiDetik: number
  /** Puncak amplitudo 0–1 selama rekaman. */
  puncak: number
}

export type PerekamHandle = {
  /** Berhenti dan kembalikan hasil rekaman. */
  berhenti: () => Promise<HasilRekam>
  /** Buang rekaman tanpa hasil. */
  batal: () => void
}

export type OpsiRekam = {
  /** Level suara 0–1 (sekitar 10x per detik). */
  onLevel?: (level: number) => void
  /** Dipanggil sekali bila batas waktu tercapai; pemanggil harus memanggil berhenti(). */
  onBatasWaktu?: () => void
  maksDetik?: number
}

export async function mulaiRekam(opsi: OpsiRekam = {}): Promise<PerekamHandle> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    },
  })

  const mime = pilihMime()
  let recorder: MediaRecorder
  try {
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 64000 } : undefined)
  } catch (e) {
    for (const t of stream.getTracks()) t.stop()
    throw e
  }

  const potongan: Blob[] = []
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) potongan.push(ev.data)
  }

  // Meter level (tidak memicu render React: pemanggil memperbarui style lewat ref).
  let ctx: AudioContext | null = null
  let analyser: AnalyserNode | null = null
  let puncak = 0
  let timerLevel: ReturnType<typeof setInterval> | null = null
  const Ctor = ctorAudioContext()
  if (Ctor) {
    try {
      ctx = new Ctor()
      // Dibuat setelah await izin mikrofon: beberapa peramban memulainya «suspended» → minta jalan.
      void ctx.resume?.().catch(() => undefined)
      const src = ctx.createMediaStreamSource(stream)
      analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      src.connect(analyser)
      const buf = new Uint8Array(analyser.fftSize)
      timerLevel = setInterval(() => {
        if (!analyser) return
        analyser.getByteTimeDomainData(buf)
        let maks = 0
        for (let i = 0; i < buf.length; i++) {
          const v = Math.abs(buf[i] - 128) / 128
          if (v > maks) maks = v
        }
        if (maks > puncak) puncak = maks
        opsi.onLevel?.(Math.min(1, maks * 1.6))
      }, 100)
    } catch {
      ctx = null
      analyser = null
    }
  }

  const mulai = Date.now()
  const maks = opsi.maksDetik ?? MAKS_DETIK_REKAM
  let timerBatas: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timerBatas = null
    opsi.onBatasWaktu?.()
  }, maks * 1000)

  let selesai = false
  function bersihkan() {
    if (selesai) return
    selesai = true
    if (timerLevel) clearInterval(timerLevel)
    if (timerBatas) clearTimeout(timerBatas)
    timerLevel = null
    timerBatas = null
    for (const t of stream.getTracks()) {
      try {
        t.stop()
      } catch {
        /* ignore */
      }
    }
    if (ctx) {
      void ctx.close().catch(() => undefined)
      ctx = null
    }
  }

  // timeslice 1 dtk: data tidak hilang bila tab bermasalah di tengah rekaman.
  recorder.start(1000)

  return {
    berhenti() {
      return new Promise<HasilRekam>((resolve, reject) => {
        const durasiDetik = (Date.now() - mulai) / 1000
        const jenis = (recorder.mimeType || mime || 'audio/webm').split(';')[0] || 'audio/webm'
        recorder.onstop = () => {
          bersihkan()
          if (!potongan.length) {
            reject(new Error('Rekaman kosong.'))
            return
          }
          resolve({
            blob: new Blob(potongan, { type: jenis }),
            mime: jenis,
            durasiDetik,
            puncak,
          })
        }
        recorder.onerror = () => {
          bersihkan()
          reject(new Error('Perekam suara gagal.'))
        }
        try {
          if (recorder.state !== 'inactive') recorder.stop()
          else recorder.onstop?.call(recorder, new Event('stop'))
        } catch (e) {
          bersihkan()
          reject(e instanceof Error ? e : new Error('Gagal menghentikan rekaman.'))
        }
      })
    },
    batal() {
      recorder.ondataavailable = null
      recorder.onstop = null
      recorder.onerror = null
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch {
        /* ignore */
      }
      bersihkan()
    },
  }
}

function tulisString(view: DataView, offset: number, s: string) {
  for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
}

/** PCM float mono → WAV 16-bit. */
export function enkodeWav(pcm: Float32Array, laju: number): Blob {
  const byteData = pcm.length * 2
  const buffer = new ArrayBuffer(44 + byteData)
  const view = new DataView(buffer)
  tulisString(view, 0, 'RIFF')
  view.setUint32(4, 36 + byteData, true)
  tulisString(view, 8, 'WAVE')
  tulisString(view, 12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, laju, true)
  view.setUint32(28, laju * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  tulisString(view, 36, 'data')
  view.setUint32(40, byteData, true)
  let o = 44
  for (let i = 0; i < pcm.length; i++, o += 2) {
    const s = Math.max(-1, Math.min(1, pcm[i]))
    view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

/**
 * Dekode rekaman (webm/mp4/ogg) → resample 16 kHz mono → naikkan volume bila terlalu pelan → WAV.
 * 16 kHz mono 16-bit ≈ 32 KB/dtk (90 dtk ≈ 2,9 MB).
 */
export async function keWav16kMono(blob: Blob): Promise<{ blob: Blob; puncak: number }> {
  const Ctor = ctorAudioContext()
  if (!Ctor || typeof OfflineAudioContext === 'undefined') {
    throw new Error('Peramban tidak mendukung konversi audio.')
  }
  const data = await blob.arrayBuffer()
  const ctx = new Ctor()
  let audio: AudioBuffer
  try {
    audio = await ctx.decodeAudioData(data)
  } finally {
    void ctx.close().catch(() => undefined)
  }
  const LAJU = 16000
  const panjang = Math.max(1, Math.ceil(audio.duration * LAJU))
  const off = new OfflineAudioContext(1, panjang, LAJU)
  const sumber = off.createBufferSource()
  sumber.buffer = audio
  sumber.connect(off.destination)
  sumber.start()
  const hasil = await off.startRendering()
  const pcm = hasil.getChannelData(0)

  // Puncak sinyal ASLI (sebelum normalisasi) → dipakai menolak rekaman yang benar-benar senyap.
  let maks = 0
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i])
    if (a > maks) maks = a
  }
  const puncak = maks
  // Normalisasi ringan: ucapan pelan (mic jauh) dinaikkan, maksimal 4x, tanpa clipping.
  if (maks > 0.001 && maks < 0.3) {
    const gain = Math.min(0.9 / maks, 4)
    for (let i = 0; i < pcm.length; i++) pcm[i] *= gain
  }
  return { blob: enkodeWav(pcm, LAJU), puncak }
}

/** Blob → base64 murni (tanpa awalan data URL). */
export function blobKeBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onerror = () => reject(new Error('Gagal membaca rekaman.'))
    fr.onload = () => {
      const hasil = String(fr.result || '')
      const i = hasil.indexOf(',')
      resolve(i >= 0 ? hasil.slice(i + 1) : hasil)
    }
    fr.readAsDataURL(blob)
  })
}
