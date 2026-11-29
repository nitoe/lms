import { bersihHtmlStimulus, stimulusKeHtml } from '../../lib/html'
import { htmlDenganRumus, useKatexSiap } from '../../lib/matematika'
import {
  adalahUrlVideo,
  daftarAudioStimulus,
  normalisasiUrlMedia,
  urlEmbedYoutube,
} from '../../lib/stimulusMedia'
import type { Soal } from '../../types/soal'
import { GambarSoal } from './GambarSoal'

/** Apakah soal punya bahan bacaan/gambar/media yang layak ditaruh di panel terpisah. */
export function punyaStimulus(soal: Soal): boolean {
  return (
    !!(soal.stimulus && soal.stimulus.trim()) ||
    !!soal.gambarId ||
    !!normalisasiUrlMedia(soal.stimulusVideoUrl) ||
    daftarAudioStimulus(soal).length > 0
  )
}

/**
 * Panel stimulus (teks bacaan + gambar + video/audio).
 * Dipakai SoalTampil (bertumpuk) dan halaman TKA (dua kolom).
 * Field media opsional — soal lama tanpa URL tetap valid (ANTIREGRESI §Soal.StimulusMedia).
 * Multi-audio: §Soal.StimulusMedia.MultiAudio.
 */
export default function StimulusSoal({ soal, className = '' }: { soal: Soal; className?: string }) {
  const siap = useKatexSiap(!!soal.rumus)
  const bersih = bersihHtmlStimulus(stimulusKeHtml(soal.stimulus))
  const videoUrl = normalisasiUrlMedia(soal.stimulusVideoUrl)
  const audioUrls = daftarAudioStimulus(soal)
  const yt = videoUrl ? urlEmbedYoutube(videoUrl) : null
  const videoOk = !!videoUrl && adalahUrlVideo(videoUrl)

  if (!bersih && !soal.gambarId && !videoOk && audioUrls.length === 0) return null
  const isi = bersih ? (siap ? htmlDenganRumus(bersih) : bersih) : ''

  return (
    <aside className={`stimulus-soal ${className}`} aria-label="Bahan bacaan">
      {isi && <div className="stimulus-teks soal-rich-view" dangerouslySetInnerHTML={{ __html: isi }} />}
      {soal.gambarId && <GambarSoal id={soal.gambarId} className="soal-img--soal" />}
      {videoOk && (
        <div className="stimulus-media stimulus-media--video">
          {yt ? (
            <div className="stimulus-video-bungkus">
              <iframe
                src={yt}
                title="Video stimulus soal"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer"
              />
            </div>
          ) : (
            <video className="stimulus-video-file" controls playsInline preload="metadata" src={videoUrl}>
              Browser tidak mendukung pemutar video.
            </video>
          )}
        </div>
      )}
      {audioUrls.length > 0 && (
        <div className="stimulus-media stimulus-media--audio">
          {audioUrls.map((url, i) => (
            <audio
              key={`${i}-${url.slice(-24)}`}
              className="stimulus-audio"
              controls
              preload="metadata"
              src={url}
              aria-label={audioUrls.length > 1 ? `Audio stimulus ${i + 1}` : 'Audio stimulus'}
            >
              Browser tidak mendukung pemutar audio.
            </audio>
          ))}
        </div>
      )}
    </aside>
  )
}
