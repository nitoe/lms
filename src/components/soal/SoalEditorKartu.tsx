import { useEffect, useRef, useState } from 'react'
import { GambarPicker } from './GambarSoal'
import AiSoalPanel from './AiSoalPanel'
import JawabanEditor from './JawabanEditor'
import RichEditor from './RichEditor'
import TkaFieldEditor, { perluEditorTka } from './TkaFieldEditor'
import { AngkaInput } from './kontrol'
import {
  BATAS_AUDIO_STIMULUS,
  BATAS_AUDIO_STIMULUS_JUMLAH,
  BATAS_VIDEO_STIMULUS,
  daftarAudioStimulus,
  formatUkuranStimulus,
  normalisasiUrlMedia,
  tulisAudioStimulus,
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
  /** Index slot audio yang sedang diunggah; -1 = idle / mode tambah. */
  const [unggahAudio, setUnggahAudio] = useState<{
    idx: number
    busy: boolean
    persen: number
    galat: string
  }>({ idx: -1, busy: false, persen: 0, galat: '' })
  /**
   * Draf lokal daftar audio (boleh berisi string kosong saat guru mengetik URL).
   * Jangan pakai daftarAudioStimulus langsung di value input — string kosong akan
   * langsung hilang karena helper memfilter URL invalid (ANTIREGRESI MultiAudio).
   */
  const [audioDraf, setAudioDraf] = useState<string[]>(() => {
    const list = daftarAudioStimulus(soal)
    return list.length > 0 ? list : ['']
  })
  const refVideo = useRef<HTMLInputElement>(null)
  /** File input untuk mengganti audio di slot tertentu. */
  const refAudioSlot = useRef<HTMLInputElement>(null)
  /** File input untuk menambah audio baru (tombol «+ Tambah audio»). */
  const refAudioTambah = useRef<HTMLInputElement>(null)
  const targetAudioIdx = useRef(0)
  const masalah = masalahSoal(soal)
  const punyaAcak = soal.tipe === 'pg' || soal.tipe === 'pgk'
  const audioTersimpan = daftarAudioStimulus(soal)

  // Sinkron draf dari props saat soal berubah (ganti nomor / muat ulang paket).
  // Hanya timpa draf bila daftar valid dari server berbeda dari draf yang sudah valid.
  // Signature string agar referensi array baru dari parent tidak mereset ketikan.
  const audioSignature = [
    soal.stimulusAudioUrl ?? '',
    ...(Array.isArray(soal.stimulusAudioUrls) ? soal.stimulusAudioUrls : []),
  ].join('\0')
  useEffect(() => {
    const dariSoal = daftarAudioStimulus(soal)
    setAudioDraf((draf) => {
      const drafValid = draf
        .map((u) => normalisasiUrlMedia(u))
        .filter((u) => !!u)
      const sama =
        dariSoal.length === drafValid.length &&
        dariSoal.every((u, i) => u === drafValid[i])
      if (sama) return draf.length > 0 ? draf : ['']
      return dariSoal.length > 0 ? dariSoal : ['']
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- audioSignature cukup
  }, [soal.id, audioSignature])

  function commitAudio(urls: string[]) {
    const fields = tulisAudioStimulus(urls)
    onChange({ ...soal, ...fields })
    const list = daftarAudioStimulus({ ...soal, ...fields })
    setAudioDraf(list.length > 0 ? list : [''])
  }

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

  /** idx >= 0 = ganti slot; idx < 0 = tambah di akhir. */
  async function prosesUnggahAudio(file: File | null | undefined, idx: number) {
    if (!file) return
    setUnggahAudio({ idx, busy: true, persen: 0, galat: '' })
    try {
      const url = await unggahStimulusAudio(file, (p) =>
        setUnggahAudio((s) => ({ ...s, persen: p })),
      )
      const list = [...audioTersimpan]
      if (idx >= 0 && idx < list.length) {
        list[idx] = url
      } else if (list.length < BATAS_AUDIO_STIMULUS_JUMLAH) {
        list.push(url)
      } else {
        list[list.length - 1] = url
      }
      commitAudio(list)
      setUnggahAudio({ idx: -1, busy: false, persen: 100, galat: '' })
    } catch (err) {
      setUnggahAudio({
        idx,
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
            Video maks. {formatUkuranStimulus(BATAS_VIDEO_STIMULUS)} (MP4/WebM); tiap audio maks.{' '}
            {formatUkuranStimulus(BATAS_AUDIO_STIMULUS)} (MP3/M4A/OGG/WAV). Boleh hingga{' '}
            {BATAS_AUDIO_STIMULUS_JUMLAH} audio. Tampil sebelum soal saat siswa mengerjakan.
          </p>
          <div className="soal-media-baris soal-media-baris--video">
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
          </div>
          <div className="soal-media-audio-list">
            <div className="soal-media-audio-kepala">
              <span>Audio (boleh lebih dari satu)</span>
              <div className="soal-media-aksi">
                <input
                  ref={refAudioTambah}
                  type="file"
                  accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/aac,.mp3,.m4a,.ogg,.wav,.aac"
                  className="sr-only"
                  tabIndex={-1}
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    // idx -1 → tambah di akhir
                    void prosesUnggahAudio(f, -1)
                  }}
                />
                {audioTersimpan.length < BATAS_AUDIO_STIMULUS_JUMLAH && (
                  <button
                    type="button"
                    className="soal-media-unggah"
                    disabled={unggahAudio.busy}
                    onClick={() => refAudioTambah.current?.click()}
                  >
                    {unggahAudio.busy && unggahAudio.idx < 0
                      ? `Mengunggah… ${unggahAudio.persen}%`
                      : '+ Tambah audio'}
                  </button>
                )}
                {audioDraf.length < BATAS_AUDIO_STIMULUS_JUMLAH &&
                  audioDraf.every((u) => !!u.trim()) && (
                  <button
                    type="button"
                    className="soal-media-unggah"
                    disabled={unggahAudio.busy}
                    onClick={() => setAudioDraf((d) => [...d, ''])}
                  >
                    + Slot URL
                  </button>
                )}
              </div>
            </div>
            {audioDraf.map((url, idx) => {
              const busyIni = unggahAudio.busy && unggahAudio.idx === idx
              return (
                <div key={idx} className="soal-media-field soal-media-field--audio">
                  <span>
                    Audio {audioDraf.length > 1 ? idx + 1 : ''}
                  </span>
                  <input
                    type="url"
                    className="soal-input"
                    inputMode="url"
                    placeholder="https://….mp3"
                    value={url}
                    disabled={unggahAudio.busy}
                    onChange={(e) => {
                      const v = e.target.value
                      setAudioDraf((d) => {
                        const next = [...d]
                        next[idx] = v
                        return next
                      })
                    }}
                    onBlur={() => {
                      // Commit URL valid ke soal; pertahankan slot kosong di draf agar bisa diketik.
                      const fields = tulisAudioStimulus(audioDraf)
                      onChange({ ...soal, ...fields })
                      const valid = daftarAudioStimulus({ ...soal, ...fields })
                      setAudioDraf((draf) => {
                        // Jika semua slot kosong/invalid → satu slot kosong.
                        if (valid.length === 0) return draf.some((u) => u.trim()) ? draf : ['']
                        // Gabungkan valid + slot kosong yang masih ada di ujung.
                        const trailingEmpty = draf.length > valid.length && !draf[draf.length - 1].trim()
                        return trailingEmpty ? [...valid, ''] : valid
                      })
                    }}
                    aria-label={`URL audio stimulus ${idx + 1}`}
                  />
                  <div className="soal-media-aksi">
                    <input
                      ref={idx === 0 ? refAudioSlot : undefined}
                      type="file"
                      accept="audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/aac,.mp3,.m4a,.ogg,.wav,.aac"
                      className="sr-only"
                      tabIndex={-1}
                      data-audio-idx={idx}
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.target.value = ''
                        const i = Number(
                          (e.target as HTMLInputElement).dataset.audioIdx ?? targetAudioIdx.current,
                        )
                        void prosesUnggahAudio(f, i)
                      }}
                    />
                    <button
                      type="button"
                      className="soal-media-unggah"
                      disabled={unggahAudio.busy}
                      onClick={(e) => {
                        targetAudioIdx.current = idx
                        const input = e.currentTarget.parentElement?.querySelector(
                          'input[type=file]',
                        ) as HTMLInputElement | null
                        input?.click()
                      }}
                    >
                      {busyIni ? `Mengunggah… ${unggahAudio.persen}%` : 'Unggah'}
                    </button>
                    {(!!url.trim() || audioDraf.length > 1 || audioTersimpan.length > 0) &&
                      !unggahAudio.busy && (
                      <button
                        type="button"
                        className="soal-media-hapus"
                        onClick={() => {
                          const next = audioDraf.filter((_, i) => i !== idx)
                          commitAudio(next)
                        }}
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                  {unggahAudio.galat && unggahAudio.idx === idx && (
                    <p className="soal-media-galat">{unggahAudio.galat}</p>
                  )}
                </div>
              )
            })}
            {unggahAudio.galat && unggahAudio.idx < 0 && (
              <p className="soal-media-galat">{unggahAudio.galat}</p>
            )}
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
