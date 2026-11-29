import { useRef, useState } from 'react'
import { GambarPicker } from './GambarSoal'
import AiSoalPanel from './AiSoalPanel'
import JawabanEditor from './JawabanEditor'
import RichEditor from './RichEditor'
import TkaFieldEditor, { perluEditorTka } from './TkaFieldEditor'
import { AngkaInput } from './kontrol'
import {
  BATAS_AUDIO_STIMULUS,
  BATAS_VIDEO_STIMULUS,
  formatUkuranStimulus,
  normalisasiUrlMedia,
  unggahStimulusAudio,
  unggahStimulusVideo,
  usulkanIndikatorDariSoal,
} from '../../lib/stimulusMedia'
import { masalahSoal, ubahTipe } from '../../lib/soal'
import type { KompleksitasSoal, Soal, TipeSoal } from '../../types/soal'
import { NAMA_KOMPLEKSITAS, URUTAN_KOMPLEKSITAS, normalisasiKompleksitas } from '../../types/soal'
import { NAMA_TIPE, URUTAN_TIPE } from '../../types/soal'

type Props = {
  soal: Soal
  nomor: number
  onChange: (s: Soal) => void
  kelas?: string
  mapel?: string
  tpNama?: string
  tpNomor?: number
  /** Materi tingkat paket TKA — kunci materi per soal. */
  paketMateri?: string
  uid?: string
  soalLain?: string[]
}

/** Kartu editor satu soal (mengikuti tata letak referensi: tipe, teks + gambar, pilihan, pengaturan bawah). */
export default function SoalEditorKartu({
  soal, nomor, onChange, kelas, mapel, tpNama, tpNomor, paketMateri, uid, soalLain,
}: Props) {
  const [pembahasanTerbuka, setPembahasanTerbuka] = useState(!!soal.pembahasan)
  const [unggahVideo, setUnggahVideo] = useState<{ busy: boolean; persen: number; galat: string }>({
    busy: false,
    persen: 0,
    galat: '',
  })
  const [unggahAudio, setUnggahAudio] = useState<{ busy: boolean; persen: number; galat: string }>({
    busy: false,
    persen: 0,
    galat: '',
  })
  const refVideo = useRef<HTMLInputElement>(null)
  const refAudio = useRef<HTMLInputElement>(null)
  const masalah = masalahSoal(soal)
  const punyaAcak = soal.tipe === 'pg' || soal.tipe === 'pgk'

  async function prosesUnggahVideo(file: File | null | undefined) {
    if (!file) return
    setUnggahVideo({ busy: true, persen: 0, galat: '' })
    try {
      const url = await unggahStimulusVideo(file, (p) =>
        setUnggahVideo((s) => ({ ...s, persen: p })),
      )
      onChange({ ...soal, stimulusVideoUrl: url })
      setUnggahVideo({ busy: false, persen: 100, galat: '' })
    } catch (err) {
      setUnggahVideo({
        busy: false,
        persen: 0,
        galat: err instanceof Error ? err.message : 'Gagal mengunggah video.',
      })
    }
  }

  async function prosesUnggahAudio(file: File | null | undefined) {
    if (!file) return
    setUnggahAudio({ busy: true, persen: 0, galat: '' })
    try {
      const url = await unggahStimulusAudio(file, (p) =>
        setUnggahAudio((s) => ({ ...s, persen: p })),
      )
      onChange({ ...soal, stimulusAudioUrl: url })
      setUnggahAudio({ busy: false, persen: 100, galat: '' })
    } catch (err) {
      setUnggahAudio({
        busy: false,
        persen: 0,
        galat: err instanceof Error ? err.message : 'Gagal mengunggah audio.',
      })
    }
  }

  return (
    <article className="soal-kartu" aria-label={`Soal ${nomor}`}>
      <header className="soal-kartu-kepala">
        <label className="soal-tipe-pilih">
          <span className="sr-only">Tipe soal</span>
          <select
            value={soal.tipe}
            onChange={(e) => onChange(ubahTipe(soal, e.target.value as TipeSoal))}
            aria-label="Tipe soal"
          >
            {URUTAN_TIPE.map((t) => (
              <option key={t} value={t}>
                {NAMA_TIPE[t]}
              </option>
            ))}
          </select>
        </label>
        {masalah.length > 0 && (
          <span className="soal-peringatan" title={masalah.join('\n')}>
            ⚠ {masalah.length} hal perlu dilengkapi
          </span>
        )}
      </header>

      {(kelas && mapel) && (
        <div className="soal-kartu-ai">
          <AiSoalPanel
            uid={uid}
            soal={soal}
            nomor={nomor}
            kelas={kelas}
            mapel={mapel}
            tpNama={tpNama}
            tpNomor={tpNomor}
            onTerapkan={onChange}
            soalLain={soalLain}
          />
        </div>
      )}

      <div className="soal-kartu-badan">
        <h3 className="soal-label">
          <span className="soal-label-ikon" aria-hidden>?</span>
          Soal {nomor} <span className="soal-wajib">*</span>
        </h3>

        <div className="soal-teks-baris">
          <div className="soal-teks-kolom">
            <RichEditor
              key={`t-${soal.id}`}
              value={soal.teks}
              minRem={9}
              placeholder="Ketik pertanyaan di sini…"
              ariaLabel={`Teks soal ${nomor}`}
              onChange={(h) => onChange({ ...soal, teks: h })}
            />
          </div>
          <div className="soal-gambar-kolom">
            <GambarPicker
              gambarId={soal.gambarId}
              label="Tambah gambar soal"
              onChange={(id) => onChange({ ...soal, gambarId: id })}
              ai={kelas && mapel ? { teksSoal: soal.teks, kelas, mapel } : undefined}
            />
          </div>
        </div>

        {perluEditorTka(soal, mapel) && <TkaFieldEditor soal={soal} mapel={mapel} paketMateri={paketMateri} onChange={onChange} />}

        <JawabanEditor soal={soal} onChange={onChange} />


        <div className="soal-media-stimulus">
          <div className="soal-blok-kepala">
            <h4 className="soal-blok-judul">Media stimulus (opsional)</h4>
            <span className="soal-sekat" />
          </div>
          <p className="soal-media-hint">
            Tempel tautan HTTPS (YouTube / mp4 / mp3) <strong>atau unggah berkas</strong> dari perangkat.
            Video maks. {formatUkuranStimulus(BATAS_VIDEO_STIMULUS)} (MP4/WebM); audio maks.{' '}
            {formatUkuranStimulus(BATAS_AUDIO_STIMULUS)} (MP3/M4A/OGG/WAV). Tampil sebelum soal saat siswa mengerjakan.
          </p>
          <div className="soal-media-baris">
            <div className="soal-media-field">
              <span>Video</span>
              <input
                type="url"
                className="soal-input"
                inputMode="url"
                placeholder="https://youtu.be/… atau https://….mp4"
                value={soal.stimulusVideoUrl ?? ''}
                disabled={unggahVideo.busy}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  onChange({ ...soal, stimulusVideoUrl: v || undefined })
                }}
                onBlur={(e) => {
                  const n = normalisasiUrlMedia(e.target.value)
                  if (e.target.value.trim() && !n) return
                  if (n !== (soal.stimulusVideoUrl ?? '')) {
                    onChange({ ...soal, stimulusVideoUrl: n || undefined })
                  }
                }}
                aria-label="URL video stimulus"
              />
              <div className="soal-media-aksi">
                <input
                  ref={refVideo}
                  type="file"
                  accept="video/mp4,video/webm,.mp4,.webm"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    void prosesUnggahVideo(f)
                  }}
                />
                <button
                  type="button"
                  className="soal-media-unggah"
                  disabled={unggahVideo.busy}
                  onClick={() => refVideo.current?.click()}
                >
                  {unggahVideo.busy ? `Mengunggah… ${unggahVideo.persen}%` : 'Unggah video'}
                </button>
                {!!soal.stimulusVideoUrl && !unggahVideo.busy && (
                  <button
                    type="button"
                    className="soal-media-hapus"
                    onClick={() => onChange({ ...soal, stimulusVideoUrl: undefined })}
                  >
                    Hapus
                  </button>
                )}
              </div>
              {unggahVideo.galat && <p className="soal-media-galat">{unggahVideo.galat}</p>}
            </div>
            <div className="soal-media-field">
              <span>Audio</span>
              <input
                type="url"
                className="soal-input"
                inputMode="url"
                placeholder="https://….mp3"
                value={soal.stimulusAudioUrl ?? ''}
                disabled={unggahAudio.busy}
                onChange={(e) => {
                  const v = e.target.value.trim()
                  onChange({ ...soal, stimulusAudioUrl: v || undefined })
                }}
                onBlur={(e) => {
                  const n = normalisasiUrlMedia(e.target.value)
                  if (e.target.value.trim() && !n) return
                  if (n !== (soal.stimulusAudioUrl ?? '')) {
                    onChange({ ...soal, stimulusAudioUrl: n || undefined })
                  }
                }}
                aria-label="URL audio stimulus"
              />
              <div className="soal-media-aksi">
                <input
                  ref={refAudio}
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/aac,.mp3,.m4a,.ogg,.wav,.aac"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    void prosesUnggahAudio(f)
                  }}
                />
                <button
                  type="button"
                  className="soal-media-unggah"
                  disabled={unggahAudio.busy}
                  onClick={() => refAudio.current?.click()}
                >
                  {unggahAudio.busy ? `Mengunggah… ${unggahAudio.persen}%` : 'Unggah audio'}
                </button>
                {!!soal.stimulusAudioUrl && !unggahAudio.busy && (
                  <button
                    type="button"
                    className="soal-media-hapus"
                    onClick={() => onChange({ ...soal, stimulusAudioUrl: undefined })}
                  >
                    Hapus
                  </button>
                )}
              </div>
              {unggahAudio.galat && <p className="soal-media-galat">{unggahAudio.galat}</p>}
            </div>
          </div>
        </div>

        <div className="soal-pembahasan">
          {pembahasanTerbuka ? (
            <>
              <div className="soal-blok-kepala">
                <h4 className="soal-blok-judul">Pembahasan (opsional)</h4>
                <span className="soal-sekat" />
                {!soal.pembahasan && (
                  <button type="button" className="lms-btn-ghost" onClick={() => setPembahasanTerbuka(false)}>
                    Tutup
                  </button>
                )}
              </div>
              <RichEditor
                key={`p-${soal.id}`}
                value={soal.pembahasan ?? ''}
                minRem={5}
                placeholder="Penjelasan yang tampil setelah siswa menjawab…"
                ariaLabel="Pembahasan"
                onChange={(h) => onChange({ ...soal, pembahasan: h || undefined })}
              />
            </>
          ) : (
            <button type="button" className="soal-tambah" onClick={() => setPembahasanTerbuka(true)}>
              + Tambah pembahasan
            </button>
          )}
        </div>
      </div>

      <footer className="soal-kartu-kaki">
        <div className="soal-kaki-indikator">
          <div className="soal-kaki-indikator-kepala">
            <span>Indikator soal (untuk kisi-kisi)</span>
            <button
              type="button"
              className="soal-indikator-ai"
              title="Buat usulan indikator dari teks soal"
              onClick={() => {
                const usul = usulkanIndikatorDariSoal(soal)
                onChange({ ...soal, indikator: usul })
              }}
            >
              Buat usulan
            </button>
          </div>
          <input
            type="text"
            className="soal-input"
            maxLength={300}
            value={soal.indikator ?? ''}
            placeholder="Contoh: Disajikan gambar rantai makanan, peserta didik dapat menentukan produsen."
            onChange={(e) => onChange({ ...soal, indikator: e.target.value })}
            aria-label="Indikator soal"
          />
        </div>
        {punyaAcak && (soal.tipe === 'pg' || soal.tipe === 'pgk') && (
          <label className="soal-kaki-kolom">
            <span>Urutan pilihan</span>
            <select
              className="soal-input"
              value={soal.acakOpsi ? 'acak' : 'tetap'}
              onChange={(e) => onChange({ ...soal, acakOpsi: e.target.value === 'acak' })}
            >
              <option value="tetap">Urutan tetap seperti ini</option>
              <option value="acak">Acak urutan pilihan</option>
            </select>
          </label>
        )}
        <label className="soal-kaki-kolom soal-kaki-kolom--kecil">
          <span>Kompleksitas</span>
          <select
            className="soal-input"
            value={normalisasiKompleksitas(soal.kompleksitas)}
            onChange={(e) => onChange({ ...soal, kompleksitas: e.target.value as KompleksitasSoal })}
            aria-label="Kompleksitas soal"
            title={NAMA_KOMPLEKSITAS[normalisasiKompleksitas(soal.kompleksitas)]}
          >
            {URUTAN_KOMPLEKSITAS.map((k) => (
              <option key={k} value={k}>{NAMA_KOMPLEKSITAS[k]}</option>
            ))}
          </select>
        </label>
        <div className="soal-kaki-kolom soal-kaki-kolom--kecil">
          <span>Estimasi waktu</span>
          <AngkaInput ariaLabel="Estimasi waktu (menit)" nilai={soal.waktuMenit} min={0} maks={120}
            satuan="Menit" onChange={(n) => onChange({ ...soal, waktuMenit: n })} />
        </div>
        <div className="soal-kaki-kolom soal-kaki-kolom--kecil">
          <span>Poin soal</span>
          <AngkaInput ariaLabel="Poin soal" nilai={soal.poin} min={0.5} maks={100}
            satuan="Poin" onChange={(n) => onChange({ ...soal, poin: n })} />
        </div>
      </footer>
    </article>
  )
}
