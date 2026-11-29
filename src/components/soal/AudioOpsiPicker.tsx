import { useEffect, useRef, useState } from 'react'
import {
  formatUkuranStimulus,
  BATAS_AUDIO_STIMULUS,
  normalisasiUrlMedia,
  adalahUrlAudio,
  unggahStimulusAudio,
} from '../../lib/stimulusMedia'

type Props = {
  /** URL HTTPS audio yang sudah tersimpan (opsional). */
  audioUrl?: string
  onChange: (url: string | undefined) => void
  /** Label singkat di tombol. */
  label?: string
  /** Mode kompak di baris opsi / pasangan. */
  kecil?: boolean
}

/**
 * Unggah atau tempel URL audio untuk satu opsi / sisi pasangan menjodohkan.
 * Memakai Storage path yang sama dengan stimulus (`lms/stimulus/{uid}/…`).
 * ANTIREGRESI §Soal.OpsiAudio.
 */
export function AudioOpsiPicker({
  audioUrl,
  onChange,
  label = 'Audio',
  kecil = false,
}: Props) {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [persen, setPersen] = useState(0)
  const [galat, setGalat] = useState('')
  const [urlDraf, setUrlDraf] = useState(audioUrl ?? '')
  useEffect(() => {
    setUrlDraf(audioUrl ?? '')
  }, [audioUrl])
  const punya = !!normalisasiUrlMedia(audioUrl) && adalahUrlAudio(audioUrl ?? '')

  async function proses(file: File | null | undefined) {
    if (!file) return
    setBusy(true)
    setPersen(0)
    setGalat('')
    try {
      const url = await unggahStimulusAudio(file, setPersen)
      onChange(url)
      setUrlDraf(url)
    } catch (err) {
      setGalat(err instanceof Error ? err.message : 'Gagal mengunggah audio.')
    } finally {
      setBusy(false)
    }
  }

  function commitUrl(raw: string) {
    const n = normalisasiUrlMedia(raw)
    if (raw.trim() && !n) {
      setGalat('URL harus HTTPS yang valid.')
      return
    }
    if (n && !adalahUrlAudio(n)) {
      setGalat('URL bukan berkas audio yang dikenali (mp3/m4a/ogg/wav).')
      return
    }
    setGalat('')
    onChange(n || undefined)
    setUrlDraf(n)
  }

  return (
    <div className={`soal-audio-opsi ${kecil ? 'soal-audio-opsi--kecil' : ''}`}>
      <input
        ref={ref}
        type="file"
        accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/aac,.mp3,.m4a,.ogg,.wav,.aac"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          void proses(f)
        }}
      />
      <div className="soal-audio-opsi-baris">
        <button
          type="button"
          className="soal-media-unggah"
          disabled={busy}
          onClick={() => ref.current?.click()}
          title={`Unggah audio (maks. ${formatUkuranStimulus(BATAS_AUDIO_STIMULUS)})`}
        >
          {busy ? `${persen}%` : punya ? 'Ganti audio' : `+ ${label}`}
        </button>
        {punya && !busy && (
          <button
            type="button"
            className="soal-media-hapus"
            onClick={() => {
              onChange(undefined)
              setUrlDraf('')
              setGalat('')
            }}
          >
            Hapus
          </button>
        )}
      </div>
      <input
        type="url"
        className="soal-input soal-audio-opsi-url"
        inputMode="url"
        placeholder="atau URL https://….mp3"
        value={urlDraf}
        disabled={busy}
        onChange={(e) => setUrlDraf(e.target.value)}
        onBlur={() => commitUrl(urlDraf)}
        aria-label={`URL ${label}`}
      />
      {punya && (
        <audio className="soal-audio-opsi-player" controls preload="metadata" src={audioUrl}>
          Browser tidak mendukung audio.
        </audio>
      )}
      {galat && <p className="soal-media-galat">{galat}</p>}
    </div>
  )
}

/** Pemutar ringkas di tampilan siswa / pratinjau. */
export function AudioOpsiPemutar({
  url,
  label = 'Audio pilihan',
}: {
  url?: string
  label?: string
}) {
  const u = normalisasiUrlMedia(url)
  if (!u || !adalahUrlAudio(u)) return null
  return (
    <audio className="tampil-opsi-audio" controls preload="metadata" src={u} aria-label={label}>
      Browser tidak mendukung audio.
    </audio>
  )
}
