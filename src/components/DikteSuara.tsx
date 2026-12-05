import { memo, useCallback, useEffect, useRef, useState } from 'react'
import {
  buatPenyimak,
  dikteLangsungDidukung,
  mintaIzinMikrofon,
  pesanErrorMikrofon,
  type Penyimak,
} from '../lib/dikteSuara'
import {
  AMBANG_SUARA,
  MAKS_DETIK_REKAM,
  MIN_DETIK_REKAM,
  keWav16kMono,
  mulaiRekam,
  rekamDidukung,
  type HasilRekam,
  type PerekamHandle,
} from '../lib/rekamDikte'
import { cekRekamAiTersedia, resetKetersediaanRekamAi, transkripDikteDenganAi } from '../lib/transkripDikteAi'

/**
 * Input suara untuk satu soal isian/uraian di Input offline. ANTIREGRESI §Offline.InputSuara.v2.
 *  - Mode «ai»     : rekam utuh → WAV → CF transkripDikteLmsAi (Gemini). Hanya akun AI.
 *  - Mode «langsung»: Web Speech API (Chrome/Edge), teks muncul saat berbicara.
 * State sementara (interim, level, timer) HARUS tetap di sini, bukan di OfflineKuisPanel:
 * di panel, setiap cuplikan merender ulang seluruh daftar soal → lag.
 * Hasil lama TIDAK BOLEH masuk ke siswa/form lain: setiap tugas async memeriksa genRef; ganti
 * siswa / kosongkan form mengubah prop `sesi` → batal total + buang rekaman tersimpan.
 */

export type ModeDikte = 'ai' | 'langsung'

type Fase = 'diam' | 'merekam' | 'memproses'

type Props = {
  soalId: string
  /** Berubah saat siswa diganti / form dikosongkan → batalkan semuanya. */
  sesi: string
  /** Soal yang sedang aktif dikte di panel (hanya satu pada satu waktu). */
  aktifId: string | null
  setAktifId: (id: string | null) => void
  bolehAi: boolean
  pilihanMode: ModeDikte
  onGantiMode: (m: ModeDikte) => void
  pertanyaan: string
  mapel: string
  tipe: 'isian' | 'uraian'
  onTeks: (soalId: string, teks: string) => void
  onInfo: (s: string) => void
  onError: (s: string) => void
}

function format(detik: number): string {
  const m = Math.floor(detik / 60)
  const s = Math.floor(detik % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

function DikteSuaraInner(props: Props) {
  const { soalId, sesi, aktifId, bolehAi, pilihanMode } = props

  const adaRekam = rekamDidukung()
  const adaLangsung = dikteLangsungDidukung()
  /** Alasan «Rekam + AI» tidak tersedia pada sesi ini (hasil pemeriksaan ketersediaan) → dikte langsung. */
  const [aiMati, setAiMati] = useState('')
  const modeAi = bolehAi && adaRekam && pilihanMode === 'ai' && !aiMati
  const modeLangsung = !modeAi && adaLangsung

  const [fase, setFase] = useState<Fase>('diam')
  const [interim, setInterim] = useState('')
  const [detik, setDetik] = useState(0)
  const [status, setStatus] = useState('')
  const [adaBlob, setAdaBlob] = useState(false)

  const faseRef = useRef<Fase>('diam')
  const aktifRef = useRef<string | null>(aktifId)
  const genRef = useRef(0)
  const perekamRef = useRef<PerekamHandle | null>(null)
  const penyimakRef = useRef<Penyimak | null>(null)
  const blobRef = useRef<{ blob: Blob; mime: string; durasi: number } | null>(null)
  const levelRef = useRef<HTMLDivElement | null>(null)
  const timerDetikRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const propsRef = useRef(props)

  useEffect(() => {
    propsRef.current = props
  })

  const ubahFase = useCallback((f: Fase) => {
    faseRef.current = f
    setFase(f)
  }, [])

  const hentikanTimerDetik = useCallback(() => {
    if (timerDetikRef.current) {
      clearInterval(timerDetikRef.current)
      timerDetikRef.current = null
    }
    if (levelRef.current) levelRef.current.style.width = '0%'
  }, [])

  /** Lepas status «aktif» di panel bila masih milik soal ini. */
  const lepasAktif = useCallback(() => {
    const p = propsRef.current
    if (aktifRef.current === p.soalId) p.setAktifId(null)
  }, [])

  /** Batalkan total tanpa menghasilkan teks. */
  const batal = useCallback(() => {
    genRef.current += 1
    perekamRef.current?.batal()
    perekamRef.current = null
    penyimakRef.current?.batal()
    penyimakRef.current = null
    hentikanTimerDetik()
    ubahFase('diam')
    setInterim('')
    setDetik(0)
  }, [hentikanTimerDetik, ubahFase])

  useEffect(() => () => batal(), [batal])

  // Ganti siswa / kosongkan form: buang semuanya, termasuk rekaman yang menunggu kirim ulang.
  useEffect(() => {
    batal()
    blobRef.current = null
    setAdaBlob(false)
    setStatus('')
  }, [sesi, batal])

  // Soal lain mulai dikte → hentikan yang ini tanpa menulis teks.
  useEffect(() => {
    aktifRef.current = aktifId
    if (aktifId !== soalId && faseRef.current !== 'diam') batal()
  }, [aktifId, soalId, batal])

  const kirimAi = useCallback(
    async (gen: number) => {
      const p = propsRef.current
      const b = blobRef.current
      if (!b) return
      ubahFase('memproses')
      setStatus('Mengubah suara menjadi teks (AI)…')
      try {
        const h = await transkripDikteDenganAi({
          audio: b.blob,
          mimeType: b.mime,
          durasiDetik: b.durasi,
          pertanyaan: p.pertanyaan,
          mapel: p.mapel,
          tipe: p.tipe,
        })
        if (genRef.current !== gen) return
        blobRef.current = null
        setAdaBlob(false)
        if (h.kosong || !h.teks) {
          setStatus('Tidak ada ucapan yang dikenali. Coba rekam lagi dengan mikrofon lebih dekat.')
        } else {
          p.onTeks(p.soalId, h.teks)
          setStatus(
            h.adaTidakJelas
              ? 'Teks ditambahkan. Ada bagian [tidak jelas] — periksa dan koreksi sebelum menyimpan.'
              : 'Teks ditambahkan. Periksa lalu simpan.',
          )
        }
        ubahFase('diam')
        lepasAktif()
      } catch (e) {
        if (genRef.current !== gen) return
        ubahFase('diam')
        lepasAktif()
        setAdaBlob(true)
        setStatus('')
        const rinci = `[${Math.max(1, Math.round(b.blob.size / 1024))} KB ${b.mime}, ${Math.round(b.durasi)} dtk]`
        p.onError(
          `Transkripsi AI gagal: ${e instanceof Error ? e.message : 'galat tak dikenal'} ${rinci}. ` +
            'Rekaman masih tersimpan: klik «Kirim ulang rekaman», atau ganti ke dikte langsung.',
        )
      }
    },
    [lepasAktif, ubahFase],
  )

  const akhiriAi = useCallback(async () => {
    const p = propsRef.current
    const h = perekamRef.current
    if (!h || faseRef.current !== 'merekam') return
    perekamRef.current = null
    const gen = genRef.current
    hentikanTimerDetik()
    ubahFase('memproses')
    setStatus('Menyiapkan rekaman…')

    let hasil: HasilRekam
    try {
      hasil = await h.berhenti()
    } catch (e) {
      if (genRef.current !== gen) return
      ubahFase('diam')
      lepasAktif()
      setStatus('')
      p.onError(e instanceof Error ? e.message : 'Rekaman gagal.')
      return
    }
    if (genRef.current !== gen) return
    if (hasil.durasiDetik < MIN_DETIK_REKAM) {
      ubahFase('diam')
      lepasAktif()
      setStatus('Rekaman terlalu singkat. Tekan 🎤, bicara, lalu tekan ■.')
      return
    }
    let blob = hasil.blob
    let mime = hasil.mime
    let puncakSinyal: number | null = null
    try {
      const w = await keWav16kMono(hasil.blob)
      blob = w.blob
      mime = 'audio/wav'
      puncakSinyal = w.puncak
    } catch {
      // Konversi gagal: kirim format asli sebagai cadangan (tanpa pemeriksaan senyap).
    }
    if (genRef.current !== gen) return
    // Senyap diperiksa dari SINYAL TERDEKODE (bukan meter level yang bisa selalu 0 bila AudioContext «suspended»).
    if (puncakSinyal !== null && puncakSinyal < AMBANG_SUARA) {
      ubahFase('diam')
      lepasAktif()
      setStatus('Tidak ada suara terdengar. Dekatkan mikrofon, pastikan tidak senyap, lalu coba lagi.')
      return
    }
    blobRef.current = { blob, mime, durasi: hasil.durasiDetik }
    setAdaBlob(true)
    await kirimAi(gen)
  }, [hentikanTimerDetik, kirimAi, lepasAktif, ubahFase])

  const mulaiLangsung = useCallback(async () => {
    const p = propsRef.current
    const gen = ++genRef.current
    p.setAktifId(p.soalId)
    ubahFase('merekam')
    setInterim('')
    setStatus('Menyiapkan mikrofon…')
    p.onError('')
    try {
      await mintaIzinMikrofon()
    } catch (e) {
      if (genRef.current !== gen) return
      ubahFase('diam')
      lepasAktif()
      setStatus('')
      p.onError(pesanErrorMikrofon(e))
      return
    }
    if (genRef.current !== gen) return
    const pen = buatPenyimak({
      onInterim: (t) => {
        if (genRef.current === gen) setInterim(t)
      },
      onFinal: (t) => {
        if (genRef.current !== gen) return
        propsRef.current.onTeks(propsRef.current.soalId, t)
        setStatus('Teks ditambahkan. Lanjutkan berbicara atau klik ■ untuk berhenti.')
      },
      onError: (m) => {
        if (genRef.current === gen) propsRef.current.onError(m)
      },
      onSelesai: () => {
        if (genRef.current !== gen) return
        penyimakRef.current = null
        ubahFase('diam')
        setInterim('')
        lepasAktif()
      },
    })
    penyimakRef.current = pen
    setStatus('')
    pen.mulai()
  }, [lepasAktif, ubahFase])

  const mulaiAi = useCallback(async () => {
    const p = propsRef.current
    const gen = ++genRef.current
    p.setAktifId(p.soalId)
    ubahFase('merekam')
    setDetik(0)
    setAdaBlob(false)
    blobRef.current = null
    setStatus('Menyiapkan mikrofon…')
    p.onError('')
    // Ketersediaan layanan AI diperiksa PARALEL dengan izin mikrofon (hasil diingat; klik berikutnya instan).
    // Bila tidak tersedia (belum di-deploy, akun/kunci belum siap) → buang rekaman, pakai dikte langsung.
    void cekRekamAiTersedia().then((r) => {
      if (r.ok || genRef.current !== gen) return
      perekamRef.current?.batal()
      perekamRef.current = null
      hentikanTimerDetik()
      setAiMati(r.alasan)
      propsRef.current.onInfo(`Rekam + AI belum tersedia (${r.alasan}); memakai dikte langsung.`)
      void mulaiLangsung()
    })
    try {
      const h = await mulaiRekam({
        maksDetik: MAKS_DETIK_REKAM,
        onLevel: (v) => {
          if (levelRef.current) levelRef.current.style.width = `${Math.round(v * 100)}%`
        },
        onBatasWaktu: () => {
          if (genRef.current !== gen) return
          propsRef.current.onInfo(`Batas rekam ${MAKS_DETIK_REKAM} detik tercapai — rekaman diproses.`)
          void akhiriAi()
        },
      })
      if (genRef.current !== gen) {
        h.batal()
        return
      }
      perekamRef.current = h
      setStatus('')
      const t0 = Date.now()
      timerDetikRef.current = setInterval(() => {
        setDetik(Math.floor((Date.now() - t0) / 1000))
      }, 500)
    } catch (e) {
      if (genRef.current !== gen) return
      ubahFase('diam')
      lepasAktif()
      setStatus('')
      p.onError(pesanErrorMikrofon(e))
    }
  }, [akhiriAi, hentikanTimerDetik, lepasAktif, mulaiLangsung, ubahFase])

  const kirimUlang = useCallback(async () => {
    const p = propsRef.current
    if (!blobRef.current) return
    const gen = ++genRef.current
    p.setAktifId(p.soalId)
    p.onError('')
    await kirimAi(gen)
  }, [kirimAi])

  function klik() {
    if (fase === 'memproses') return
    if (fase === 'merekam') {
      if (modeAi) {
        if (!perekamRef.current) {
          // Masih menunggu izin mikrofon: batalkan saja.
          batal()
          lepasAktif()
          setStatus('')
          return
        }
        void akhiriAi()
      } else {
        penyimakRef.current?.berhenti()
      }
      return
    }
    if (modeAi) void mulaiAi()
    else void mulaiLangsung()
  }

  if (!modeAi && !modeLangsung) return null

  const merekam = fase === 'merekam'
  const memproses = fase === 'memproses'
  const bisaGantiMode = bolehAi && adaRekam && adaLangsung && fase === 'diam'

  return (
    <>
      <button
        type="button"
        title={
          merekam
            ? 'Berhenti merekam'
            : memproses
              ? 'Sedang memproses…'
              : modeAi
                ? 'Rekam jawaban (AI menuliskan teksnya)'
                : 'Input suara (Bahasa Indonesia)'
        }
        aria-pressed={merekam}
        disabled={memproses}
        onClick={klik}
        className={`absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border text-sm transition ${
          merekam
            ? 'border-rose-500 bg-rose-600 text-white shadow animate-pulse'
            : memproses
              ? 'border-slate-200 bg-slate-100 text-slate-400'
              : 'border-slate-200 bg-white text-slate-600 hover:border-muh-300 hover:bg-muh-50 hover:text-muh-800'
        }`}
      >
        <span aria-hidden>{merekam ? '■' : memproses ? '⏳' : '🎤'}</span>
        <span className="sr-only">{merekam ? 'Berhenti' : memproses ? 'Memproses' : 'Mikrofon'}</span>
      </button>

      <div className="mt-1.5 space-y-1" aria-live="polite">
        {merekam && modeAi ? (
          status ? (
            <p className="text-[11px] font-medium text-rose-700">{status}</p>
          ) : (
            <>
              <div className="h-1.5 w-full overflow-hidden rounded bg-rose-100">
                <div
                  ref={levelRef}
                  className="h-full rounded bg-rose-500 transition-[width] duration-100"
                  style={{ width: '0%' }}
                />
              </div>
              <p className="text-[11px] font-medium text-rose-700">
                Merekam · {format(detik)} / {format(MAKS_DETIK_REKAM)} — bacakan jawaban siswa, klik ■ bila
                selesai. Teks muncul setelah diproses AI.
              </p>
            </>
          )
        ) : null}

        {merekam && !modeAi ? (
          <>
            <p className="text-[11px] font-medium text-rose-700">
              {status || 'Mendengarkan… klik tombol mikrofon lagi untuk berhenti.'}
            </p>
            {interim ? (
              <p className="rounded-md bg-rose-50 px-2 py-1 text-[11px] text-rose-900">
                <span className="font-semibold">Mendengar: </span>
                {interim}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">Ucapkan dengan jelas…</p>
            )}
          </>
        ) : null}

        {memproses ? <p className="text-[11px] font-medium text-violet-700">{status || 'Memproses…'}</p> : null}

        {fase === 'diam' ? (
          <>
            {status ? (
              <p className="text-[11px] font-medium text-emerald-700">{status}</p>
            ) : (
              <p className="text-[11px] text-slate-500">
                {modeAi
                  ? 'Klik 🎤, bacakan jawaban siswa sekali jalan, lalu klik ■. AI menuliskan teksnya (butuh internet); selalu bisa diedit manual.'
                  : 'Tips: klik 🎤 lalu ucapkan jawaban siswa (Bahasa Indonesia). Butuh izin mikrofon + internet (layanan dikte Chrome/Edge). Bisa dikoreksi manual setelahnya.'}
              </p>
            )}
            {adaBlob ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1 text-[11px] font-medium text-violet-900 hover:bg-violet-100"
                  onClick={() => void kirimUlang()}
                >
                  ↻ Kirim ulang rekaman
                </button>
                <button
                  type="button"
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800"
                  onClick={() => {
                    blobRef.current = null
                    setAdaBlob(false)
                    setStatus('')
                  }}
                >
                  Buang rekaman
                </button>
              </div>
            ) : null}
            {bisaGantiMode ? (
              <button
                type="button"
                className="text-[11px] font-medium text-muh-700 underline-offset-2 hover:underline"
                onClick={() => {
                  if (modeAi) {
                    props.onGantiMode('langsung')
                  } else {
                    // Coba lagi: lupakan hasil pemeriksaan lama (mis. fungsi baru saja di-deploy).
                    resetKetersediaanRekamAi()
                    setAiMati('')
                    props.onGantiMode('ai')
                  }
                }}
              >
                {modeAi
                  ? 'Ganti ke dikte langsung (teks muncul saat bicara)'
                  : aiMati
                    ? `Coba rekam + AI lagi (sebelumnya: ${aiMati})`
                    : 'Coba rekam + AI (lebih akurat; teks muncul setelah selesai)'}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  )
}

const DikteSuara = memo(DikteSuaraInner)
export default DikteSuara
