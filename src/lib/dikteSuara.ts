/**
 * Dikte langsung (Web Speech API) untuk input jawaban offline.
 * ANTIREGRESI §Offline.InputSuara.v2 — jangan kembalikan perilaku lama:
 *  - hentikan manual = stop() TANPA abort() (abort membuang kata terakhir yang belum final);
 *  - interim yang belum final saat sesi berakhir DIKOMIT, bukan dibuang;
 *  - restart sesi cepat (±80 ms), bukan 350 ms (kata di celah antar-sesi hilang);
 *  - state interim hidup di komponen dikte, bukan di panel besar (lag render ulang).
 * Bukan STT on-device: butuh layanan dikte peramban + internet (Chrome/Edge).
 */

type SpeechRecLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
  maxAlternatives: number
  start: () => void
  stop: () => void
  abort: () => void
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null
  onerror: ((ev: { error?: string }) => void) | null
  onend: (() => void) | null
}

type SpeechRecognitionEventLike = {
  resultIndex: number
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>
}

type SpeechCtor = new () => SpeechRecLike

function ctorSpeech(): SpeechCtor | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor
    webkitSpeechRecognition?: SpeechCtor
  }
  return w.SpeechRecognition || w.webkitSpeechRecognition || null
}

export function dikteLangsungDidukung(): boolean {
  return ctorSpeech() !== null
}

/** HP/tablet: continuous=false (lebih stabil di Chrome Android). Desktop: continuous=true. */
function perangkatSeluler(): boolean {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua)
}

let izinMicSudah = false

/** Minta izin mikrofon eksplisit sekali per tab (banyak Chrome hanya stabil setelah ini). */
export async function mintaIzinMikrofon(): Promise<void> {
  if (izinMicSudah) return
  if (!navigator.mediaDevices?.getUserMedia) return
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
  })
  for (const t of stream.getTracks()) {
    try {
      t.stop()
    } catch {
      /* ignore */
    }
  }
  izinMicSudah = true
}

/** Pesan ramah untuk kegagalan getUserMedia. */
export function pesanErrorMikrofon(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Izin mikrofon ditolak. Izinkan mikrofon di pengaturan situs, lalu coba lagi.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') {
    return 'Tidak ada mikrofon terdeteksi di perangkat ini.'
  }
  if (name === 'NotReadableError') {
    return 'Mikrofon sedang dipakai aplikasi lain. Tutup aplikasi itu, lalu coba lagi.'
  }
  return e instanceof Error ? e.message : 'Tidak bisa mengakses mikrofon.'
}

export type AlasanSelesai = 'berhenti' | 'error' | 'kosong'

export type PenyimakCallback = {
  /** Cuplikan sementara (belum final). Boleh sering dipanggil. */
  onInterim: (teks: string) => void
  /** Potongan final (atau interim terakhir yang dikomit saat sesi berakhir). */
  onFinal: (teks: string) => void
  onError: (pesan: string) => void
  /** Sesi berhenti PERMANEN (setelah semua teks terakhir dikomit). */
  onSelesai: (alasan: AlasanSelesai) => void
}

export type Penyimak = {
  mulai: () => void
  /** Hentikan dengan rapi: kata terakhir tetap dikomit. */
  berhenti: () => void
  /** Buang segalanya (ganti siswa, kosongkan form, unmount). Tidak mengomit apa pun. */
  batal: () => void
}

const JEDA_RESTART_MS = 80
const MAKS_RESTART_KOSONG = 4

export function buatPenyimak(cb: PenyimakCallback): Penyimak {
  let aktif = false
  let dibuang = false
  let rec: SpeechRecLike | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let interimTerakhir = ''
  let pernahHasil = false
  let kosongBeruntun = 0
  let selesaiDilapor = false
  let galat = false

  function lapor(alasan: AlasanSelesai) {
    if (selesaiDilapor) return
    selesaiDilapor = true
    cb.onSelesai(alasan)
  }

  function komitInterim() {
    const t = interimTerakhir.trim()
    interimTerakhir = ''
    if (t && !dibuang) {
      pernahHasil = true
      cb.onFinal(t)
    }
  }

  function bersihTimer() {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
  }

  function bukaSesi() {
    if (!aktif || dibuang) return
    const Ctor = ctorSpeech()
    if (!Ctor) {
      aktif = false
      cb.onError('Peramban tidak mendukung input suara. Gunakan Chrome/Edge, atau ketik manual.')
      lapor('error')
      return
    }
    const r = new Ctor()
    r.lang = 'id-ID'
    r.continuous = !perangkatSeluler()
    r.interimResults = true
    r.maxAlternatives = 1

    r.onresult = (ev) => {
      if (dibuang) return
      let finalChunk = ''
      let interimChunk = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const row = ev.results[i]
        if (!row) continue
        const t = row[0]?.transcript || ''
        if (row.isFinal) finalChunk += t
        else interimChunk += t
      }
      if (finalChunk.trim()) {
        pernahHasil = true
        kosongBeruntun = 0
        interimTerakhir = ''
        cb.onFinal(finalChunk.trim())
      }
      if (interimChunk.trim()) {
        interimTerakhir = interimChunk.trim()
        cb.onInterim(interimTerakhir)
      } else if (finalChunk.trim()) {
        cb.onInterim('')
      }
    }

    r.onerror = (ev) => {
      const code = ev?.error || ''
      const fatal = (pesan: string) => {
        aktif = false
        galat = true
        bersihTimer()
        cb.onError(pesan)
      }
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        fatal('Izin mikrofon ditolak. Izinkan mikrofon di pengaturan peramban, lalu coba lagi.')
        return
      }
      if (code === 'network') {
        fatal('Layanan dikte peramban membutuhkan koneksi internet (Chrome/Edge). Periksa jaringan, atau ketik manual.')
        return
      }
      if (code === 'audio-capture') {
        fatal('Peramban tidak bisa mengakses mikrofon (audio-capture). Tutup aplikasi lain yang memakai mic, lalu coba lagi.')
        return
      }
      // no-speech / aborted: biarkan onend yang memutuskan restart
      if (code && code !== 'aborted' && code !== 'no-speech') {
        cb.onError(`Input suara gagal (${code}). Coba lagi atau ketik manual.`)
      }
    }

    r.onend = () => {
      if (rec === r) rec = null
      // Interim yang belum sempat final jangan dibuang (penyebab kata hilang di versi lama).
      komitInterim()
      if (dibuang) return
      if (aktif) {
        if (!pernahHasil) kosongBeruntun += 1
        if (!pernahHasil && kosongBeruntun >= MAKS_RESTART_KOSONG) {
          aktif = false
          cb.onError(
            'Mikrofon tidak menangkap suara. Pastikan izin mikrofon diizinkan, bukan mode senyap, dan coba di Chrome/Edge. Atau ketik manual.',
          )
          lapor('kosong')
          return
        }
        bersihTimer()
        timer = setTimeout(() => {
          timer = null
          bukaSesi()
        }, JEDA_RESTART_MS)
        return
      }
      // Sudah diminta berhenti (atau error fatal): sesi ini terakhir.
      lapor(galat ? 'error' : 'berhenti')
    }

    try {
      r.start()
      rec = r
    } catch {
      // Chrome kadang menolak start() bila sesi lama belum benar-benar usai → coba sekali lagi singkat.
      bersihTimer()
      timer = setTimeout(() => {
        timer = null
        if (!aktif || dibuang) return
        try {
          const lagi = new Ctor()
          lagi.lang = r.lang
          lagi.continuous = r.continuous
          lagi.interimResults = true
          lagi.maxAlternatives = 1
          lagi.onresult = r.onresult
          lagi.onerror = r.onerror
          lagi.onend = r.onend
          lagi.start()
          rec = lagi
        } catch {
          aktif = false
          cb.onError('Tidak bisa memulai input suara. Coba lagi atau ketik manual.')
          lapor('error')
        }
      }, 200)
    }
  }

  return {
    mulai() {
      aktif = true
      dibuang = false
      galat = false
      selesaiDilapor = false
      pernahHasil = false
      kosongBeruntun = 0
      interimTerakhir = ''
      bukaSesi()
    },
    berhenti() {
      if (!aktif && !rec) {
        komitInterim()
        lapor('berhenti')
        return
      }
      aktif = false
      bersihTimer()
      if (rec) {
        try {
          rec.stop() // BUKAN abort(): biarkan hasil terakhir selesai lalu onend → komit → lapor
        } catch {
          komitInterim()
          lapor('berhenti')
        }
      } else {
        komitInterim()
        lapor('berhenti')
      }
    },
    batal() {
      aktif = false
      dibuang = true
      interimTerakhir = ''
      selesaiDilapor = true
      bersihTimer()
      const r = rec
      rec = null
      if (r) {
        r.onresult = null
        r.onerror = null
        r.onend = null
        try {
          r.abort()
        } catch {
          /* ignore */
        }
      }
    },
  }
}
