import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { muatSiswaKelas, type SiswaDasar } from '../lib/siswaAuth'
import { simpanJawabanOffline } from '../lib/offlineKuis'
import { urutanCetakSoal } from '../lib/urutanCetakSoal'
import {
  daftarJawabanKuis,
  formatSkor100,
  ringkasPerSiswa,
  simpanNilaiManual,
  type JawabanKuis,
} from '../lib/jawabanKuis'
import { teksPolos } from '../lib/html'
import {
  analisisSiswaDenganAi,
  bolehAnalisisKuisAi,
  type HasilAnalisisSiswaAi,
} from '../lib/analisisKuisAi'
import { perbaikiDikteDenganAi } from '../lib/perbaikiDikteAi'
import { useAuth } from '../context/AuthContext'
import type { KuisLms, SoalKuis } from '../types/kuis'
import { bolehInputHasilKuis, normalisasiStatusKuis } from '../types/kuis'
import { NAMA_TIPE, type TipeSoal } from '../types/soal'
import RichView from './soal/RichView'
import { GambarSoal } from './soal/GambarSoal'
import { UmpanBalikAiSiswa, CatatanPenilaianAi } from './UmpanBalikAiSiswa'
import PilihKualitasAi from './PilihKualitasAi'
import { teksBiaya } from '../lib/kualitasAi'

type Props = {
  kuis: KuisLms
  onTersimpan?: () => void
}

function kosongkanJawabanObj(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true
  if (Array.isArray(v) && v.length === 0) return true
  if (typeof v === 'object' && !Array.isArray(v) && Object.keys(v as object).length === 0) return true
  return false
}

/**
 * Prefill form dari dokumen lms_jawaban (percobaan terbaru siswa).
 * Mengembalikan state jawaban + skorOverride (isian/uraian dari detail).
 */
function dariJawabanTersimpan(
  j: JawabanKuis,
  soalList: SoalKuis[],
): { jawaban: Record<string, unknown>; skorOverride: Record<string, number> } {
  const jawaban: Record<string, unknown> = {}
  const raw = j.jawaban ?? {}
  for (const s of soalList) {
    if (Object.prototype.hasOwnProperty.call(raw, s.id)) {
      jawaban[s.id] = raw[s.id]
    }
  }
  const skorOverride: Record<string, number> = {}
  for (const d of j.detail ?? []) {
    if (typeof d.skor !== 'number') continue
    const s = soalList.find((x) => x.id === d.soalId)
    if (!s) continue
    // Isian/uraian & yang dinilai manual: tampilkan skor tersimpan
    if (s.tipe === 'isian' || s.tipe === 'uraian' || d.butuhManual || d.dinilaiManual) {
      skorOverride[d.soalId] = d.skor
    }
  }
  return { jawaban, skorOverride }
}

/**
 * Input jawaban kuis offline: pilih siswa → isi/edit jawaban → nilai otomatis + AI.
 * - Memuat ulang jawaban & skor yang sudah tersimpan saat siswa dipilih ulang.
 * - Bantu AI memakai jawabanId percobaan terbaru (tanpa wajib simpan ulang dulu).
 */

/** Web Speech API (Chrome/Edge). null jika tidak didukung. */
type SpeechRecLike = {
  lang: string
  continuous: boolean
  interimResults: boolean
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

function buatSpeechRecognition(): SpeechRecLike | null {
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike
    webkitSpeechRecognition?: new () => SpeechRecLike
  }
  const SR = w.SpeechRecognition || w.webkitSpeechRecognition
  if (!SR) return null
  const r = new SR()
  r.lang = 'id-ID'
  // continuous=false lebih stabil di Chrome Android: satu frasa → onend → restart.
  // continuous=true sering onend cepat + restart setTimeout tanpa user-gesture → flicker.
  r.continuous = false
  r.interimResults = true
  return r
}

/** Tambah teks dikte ke jawaban isian/uraian (spasi otomatis). */
function appendTranscript(
  prev: Record<string, unknown>,
  soalId: string,
  potongan: string,
): Record<string, unknown> {
  const t = potongan.trim()
  if (!t) return prev
  const cur = typeof prev[soalId] === 'string' ? String(prev[soalId]) : ''
  const gap = cur && !/\s$/.test(cur) ? ' ' : ''
  return { ...prev, [soalId]: cur + gap + t }
}

/** Minta izin mikrofon eksplisit (banyak Chrome hanya stabil setelah ini). */
async function mintaIzinMikrofon(): Promise<void> {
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
}

export default function OfflineKuisPanel({ kuis, onTersimpan }: Props) {
  const { user } = useAuth()
  const bolehAi = bolehAnalisisKuisAi(user?.uid)
  const [siswaList, setSiswaList] = useState<SiswaDasar[] | null>(null)
  const [ringkasJawaban, setRingkasJawaban] = useState<Map<string, JawabanKuis>>(new Map())
  const [cari, setCari] = useState('')
  const [siswaId, setSiswaId] = useState('')
  const [jawaban, setJawaban] = useState<Record<string, unknown>>({})
  const [skorOverride, setSkorOverride] = useState<Record<string, number>>({})
  const [busy, setBusy] = useState(false)
  const [busyAi, setBusyAi] = useState(false)
  /** Soal id yang sedang diperbaiki dikte AI. */
  const [busyDikteAi, setBusyDikteAi] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [hasilAi, setHasilAi] = useState<HasilAnalisisSiswaAi | null>(null)
  const [lastJawabanId, setLastJawabanId] = useState<string | null>(null)
  const [lastSkor, setLastSkor] = useState<{ skor: number; total: number; percobaan: number } | null>(
    null,
  )
  /** true = form diisi dari data tersimpan; simpan ulang = percobaan baru */
  const [modeEditTersimpan, setModeEditTersimpan] = useState(false)

  /** Soal yang sedang direkam suara (isian/uraian). */
  const [dengarSoalId, setDengarSoalId] = useState<string | null>(null)
  const [dukungSuara, setDukungSuara] = useState(false)
  /** Cuplikan interim (belum final) agar user melihat ada respons. */
  const [interimTeks, setInterimTeks] = useState('')
  const recRef = useRef<SpeechRecLike | null>(null)
  /** Target soal yang user minta terus didengar (tahan restart onend). */
  const listeningTargetRef = useRef<string | null>(null)
  /** Cegah race restart ganda. */
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  /** Sudah dapat minimal 1 final di sesi ini. */
  const pernahHasilRef = useRef(false)
  /** Restart kosong beruntun (tanpa hasil) — hentikan agar tidak flicker. */
  const restartKosongRef = useRef(0)
  /** Izin mic sudah diminta di sesi tab ini. */
  const izinMicRef = useRef(false)

  /** Urutan & nomor sama lembar cetak (objektif → isian → uraian). ANTIREGRESI §Kuis.OfflineUrutanCetak. */
  const soalCetak = useMemo(() => urutanCetakSoal(kuis.soal ?? []), [kuis.soal])
  const soal = useMemo(() => soalCetak.map((it) => it.s), [soalCetak])

  const siswaNama = useMemo(
    () => siswaList?.find((s) => s.id === siswaId)?.nama || '',
    [siswaList, siswaId],
  )

  const muatStatus = useCallback(async () => {
    try {
      const list = await daftarJawabanKuis(kuis.id, kuis.kelas, kuis.mapel)
      const ringkas = ringkasPerSiswa(list)
      const map = new Map<string, JawabanKuis>()
      for (const j of ringkas) {
        if (j.siswaId) map.set(j.siswaId, j)
      }
      setRingkasJawaban(map)
      return map
    } catch {
      setRingkasJawaban(new Map())
      return new Map<string, JawabanKuis>()
    }
  }, [kuis.id, kuis.kelas, kuis.mapel])

  useEffect(() => {
    void (async () => {
      try {
        setSiswaList(await muatSiswaKelas(kuis.kelas))
      } catch {
        setSiswaList([])
      }
    })()
  }, [kuis.kelas])

  useEffect(() => {
    void muatStatus()
  }, [muatStatus])

  const siswaTerfilter = useMemo(() => {
    const list = siswaList || []
    const q = cari.trim().toLowerCase()
    const filtered = q ? list.filter((s) => s.nama.toLowerCase().includes(q)) : list
    return [...filtered].sort((a, b) => {
      const aDone = ringkasJawaban.has(a.id) ? 1 : 0
      const bDone = ringkasJawaban.has(b.id) ? 1 : 0
      if (aDone !== bDone) return aDone - bDone
      return a.nama.localeCompare(b.nama, 'id')
    })
  }, [siswaList, cari, ringkasJawaban])

  const sudahIsiCount = useMemo(() => {
    let n = 0
    for (const s of soal) {
      if (!kosongkanJawabanObj(jawaban[s.id])) n += 1
    }
    return n
  }, [jawaban, soal])

  const setJawab = useCallback((soalId: string, v: unknown) => {
    setJawaban((prev) => ({ ...prev, [soalId]: v }))
  }, [])

  function kosongkanFormSaja() {
    stopDengar()
    setJawaban({})
    setSkorOverride({})
    setHasilAi(null)
    setInfo('')
    setError('')
  }

  /** Muat form dari dokumen tersimpan (jika ada). */
  function muatDariTersimpan(j: JawabanKuis) {
    const { jawaban: jw, skorOverride: so } = dariJawabanTersimpan(j, soal)
    setJawaban(jw)
    setSkorOverride(so)
    setLastJawabanId(j.id)
    setLastSkor({
      skor: j.skorOtomatis,
      total: j.totalPoin,
      percobaan: j.percobaan,
    })
    setModeEditTersimpan(true)
    setHasilAi(null)
    setError('')
    setInfo(
      `Memuat percobaan #${j.percobaan} (skor ${formatSkor100(j.skorOtomatis, j.totalPoin)}/100). ` +
        `Ubah jawaban lalu simpan = percobaan baru. Bantu AI & skor manual memakai data tersimpan ini.`,
    )
  }

  function pilihSiswa(id: string) {
    stopDengar()
    setSiswaId(id)
    setHasilAi(null)
    setError('')
    setInfo('')
    if (!id) {
      setJawaban({})
      setSkorOverride({})
      setLastJawabanId(null)
      setLastSkor(null)
      setModeEditTersimpan(false)
      return
    }
    const existing = ringkasJawaban.get(id)
    if (existing) {
      muatDariTersimpan(existing)
    } else {
      setJawaban({})
      setSkorOverride({})
      setLastJawabanId(null)
      setLastSkor(null)
      setModeEditTersimpan(false)
    }
  }

  function mulaiPercobaanBaru() {
    kosongkanFormSaja()
    setLastJawabanId(null)
    setLastSkor(null)
    setModeEditTersimpan(false)
    setInfo('Form dikosongkan. Simpan akan membuat percobaan baru.')
  }

  // Kuis berstatus Draf belum boleh diisi hasilnya (selaras tugas). Dokumen lama kuis offline
  // dinormalisasi menjadi «aktif guru», jadi tidak terblokir.
  const statusKuis = normalisasiStatusKuis(kuis.statusKuis, kuis.aktif, kuis.modePelaksanaan)
  const bolehInput = bolehInputHasilKuis(statusKuis)

  async function simpan() {
    if (!bolehInput) {
      setError('Kuis masih berstatus Draf. Ubah ke «Aktif guru» atau «Aktif siswa» di daftar kuis sebelum memasukkan hasil.')
      return
    }
    if (!siswaId) {
      setError('Pilih siswa terlebih dahulu.')
      return
    }
    if (sudahIsiCount < soal.length) {
      const ok = window.confirm(
        `Baru ${sudahIsiCount} dari ${soal.length} soal yang diisi. Simpan tetap?`,
      )
      if (!ok) return
    }
    setBusy(true)
    setError('')
    setInfo('')
    setHasilAi(null)
    try {
      const res = await simpanJawabanOffline({
        kuisId: kuis.id,
        siswaId,
        siswaNama,
        jawaban: jawaban as Record<string, never>,
        skorOverride: Object.keys(skorOverride).length ? skorOverride : undefined,
      })
      setLastJawabanId(res.jawabanId)
      setLastSkor({ skor: res.skor, total: res.totalPoin, percobaan: res.percobaan })
      setModeEditTersimpan(true)
      setInfo(
        `Tersimpan. Skor ${formatSkor100(res.skor, res.totalPoin)}/100 (${res.skor}/${res.totalPoin} poin) · percobaan #${res.percobaan}` +
          (res.status === 'sebagian_manual' ? ' · ada uraian perlu dinilai' : '') +
          (bolehAi ? ' · Anda bisa memakai Bantu nilai AI sekarang.' : ''),
      )
      await muatStatus()
      onTersimpan?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  async function bantuNilaiAi() {
    // Ambil jawabanId: state lokal, atau dokumen tersimpan siswa terpilih (ringkas).
    let jawabanId = lastJawabanId
    if (!jawabanId && siswaId) {
      const existing = ringkasJawaban.get(siswaId)
      if (existing?.id) {
        jawabanId = existing.id
        setLastJawabanId(existing.id)
      }
    }
    if (!jawabanId) {
      setError(
        'Belum ada dokumen jawaban tersimpan. Simpan dulu (atau pilih siswa yang sudah diinput), lalu bantu nilai AI.',
      )
      return
    }
    const nIsianUraian = (kuis.soal ?? []).filter(
      (s) => s.tipe === 'isian' || s.tipe === 'uraian',
    ).length
    if (nIsianUraian === 0) {
      setError(
        'Kuis ini tidak punya soal isian/uraian. Bantu nilai AI hanya untuk isian & uraian.',
      )
      return
    }
    setBusyAi(true)
    setError('')
    setInfo('')
    try {
      const h = await analisisSiswaDenganAi(kuis.id, jawabanId)
      setHasilAi(h)
      if (!h.penilaian?.length) {
        setError(
          'AI tidak mengembalikan skor butir. Pastikan isian/uraian sudah diisi lalu disimpan, lalu coba lagi.',
        )
        return
      }
      const next: Record<string, number> = { ...skorOverride }
      for (const p of h.penilaian) {
        if (typeof p.skor === 'number') next[p.soalId] = p.skor
      }
      setSkorOverride(next)
      setInfo(
        `Saran skor AI siap (${h.penilaian.length} butir). Tinjau di bawah, lalu klik «Terapkan skor AI ke nilai».`,
      )
    } catch (e) {
      // Firebase HttpsError / Functions error sering punya code + message
      const any = e as { code?: string; message?: string }
      const code = typeof any?.code === 'string' ? any.code : ''
      const msg = e instanceof Error ? e.message : String(e ?? 'Gagal memanggil AI.')
      if (code.includes('permission-denied') || /izin|diizinkan|permission/i.test(msg)) {
        setError(
          'Analisis AI hanya untuk akun yang diizinkan (UID+email AI). Pastikan Anda login dengan akun AI.',
        )
      } else if (code.includes('failed-precondition') || /GEMINI|API_KEY/i.test(msg)) {
        setError('Konfigurasi AI di server belum siap (GEMINI_API_KEY). Hubungi admin deploy functions.')
      } else if (code.includes('not-found') || /tidak ditemukan/i.test(msg)) {
        setError('Dokumen jawaban atau kuis tidak ditemukan. Simpan ulang jawaban siswa, lalu coba lagi.')
      } else {
        setError(msg || 'Gagal memanggil AI.')
      }
    } finally {
      setBusyAi(false)
    }
  }

  async function terapkanSkorAi() {
    if (!hasilAi || !lastJawabanId) {
      setError('Tidak ada saran AI atau dokumen jawaban. Jalankan Bantu nilai AI dulu.')
      return
    }
    if (!hasilAi.penilaian.length) {
      setError('AI tidak mengembalikan penilaian butir isian/uraian.')
      return
    }
    setBusy(true)
    setError('')
    try {
      let ok = 0
      for (const p of hasilAi.penilaian) {
        await simpanNilaiManual({
          jawabanId: lastJawabanId,
          soalId: p.soalId,
          skor: p.skor,
        })
        ok += 1
      }
      setInfo(`Skor AI diterapkan pada ${ok} butir isian/uraian.`)
      const map = await muatStatus()
      const j = siswaId ? map.get(siswaId) : undefined
      if (j) {
        setLastSkor({ skor: j.skorOtomatis, total: j.totalPoin, percobaan: j.percobaan })
        // Sinkron skorOverride dari detail terbaru
        const { skorOverride: so } = dariJawabanTersimpan(j, soal)
        setSkorOverride(so)
      }
      onTersimpan?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menerapkan skor AI.')
    } finally {
      setBusy(false)
    }
  }

  function soalTerisi(soalId: string): boolean {
    return !kosongkanJawabanObj(jawaban[soalId])
  }

  useEffect(() => {
    setDukungSuara(!!buatSpeechRecognition())
    return () => {
      listeningTargetRef.current = null
      if (restartTimerRef.current) {
        clearTimeout(restartTimerRef.current)
        restartTimerRef.current = null
      }
      try {
        recRef.current?.abort()
      } catch {
        /* ignore */
      }
      recRef.current = null
    }
  }, [])

  function stopDengar() {
    listeningTargetRef.current = null
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current)
      restartTimerRef.current = null
    }
    try {
      recRef.current?.stop()
    } catch {
      /* ignore */
    }
    try {
      recRef.current?.abort()
    } catch {
      /* ignore */
    }
    recRef.current = null
    setDengarSoalId(null)
    setInterimTeks('')
    restartKosongRef.current = 0
  }

  function jadwalRestart(soalId: string) {
    if (listeningTargetRef.current !== soalId) return
    if (restartTimerRef.current) clearTimeout(restartTimerRef.current)
    // Tanpa hasil 4x berturut → hentikan (hindari flicker)
    if (!pernahHasilRef.current && restartKosongRef.current >= 4) {
      listeningTargetRef.current = null
      setDengarSoalId(null)
      setInterimTeks('')
      setError(
        'Mikrofon tidak menangkap suara. Pastikan izin mikrofon diizinkan, bukan mode senyap, dan coba di Chrome/Edge. Atau ketik manual.',
      )
      setInfo('')
      return
    }
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null
      if (listeningTargetRef.current !== soalId) return
      mulaiRecognition(soalId, false)
    }, 350)
  }

  function pasangHandler(rec: SpeechRecLike, soalId: string) {
    rec.onresult = (ev) => {
      let finalChunk = ''
      let interimChunk = ''
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const row = ev.results[i]
        if (!row) continue
        const t = row[0]?.transcript || ''
        if (row.isFinal) finalChunk += t
        else interimChunk += t
      }
      if (interimChunk.trim()) {
        setInterimTeks(interimChunk.trim())
      }
      if (finalChunk.trim()) {
        pernahHasilRef.current = true
        restartKosongRef.current = 0
        setInterimTeks('')
        setJawaban((prev) => appendTranscript(prev, soalId, finalChunk))
        setInfo('Teks ditambahkan. Ucapkan lagi atau klik mikrofon untuk berhenti.')
      }
    }
    rec.onerror = (ev) => {
      const code = ev?.error || ''
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        listeningTargetRef.current = null
        setError('Izin mikrofon ditolak. Izinkan mikrofon di pengaturan peramban, lalu coba lagi.')
        setDengarSoalId(null)
        setInterimTeks('')
        recRef.current = null
        return
      }
      if (code === 'network') {
        listeningTargetRef.current = null
        setError(
          'Layanan dikte peramban membutuhkan koneksi internet (Chrome/Edge). Periksa jaringan, atau ketik manual.',
        )
        setDengarSoalId(null)
        setInterimTeks('')
        recRef.current = null
        return
      }
      if (code === 'audio-capture') {
        listeningTargetRef.current = null
        setError(
          'Peramban tidak bisa mengakses mikrofon (audio-capture). Tutup aplikasi lain yang memakai mic, lalu coba lagi.',
        )
        setDengarSoalId(null)
        setInterimTeks('')
        recRef.current = null
        return
      }
      // no-speech / aborted: biarkan onend yang memutuskan restart
      if (code && code !== 'aborted' && code !== 'no-speech') {
        setError(`Input suara gagal (${code}). Coba lagi atau ketik manual.`)
      }
    }
    rec.onend = () => {
      if (recRef.current === rec) recRef.current = null
      if (listeningTargetRef.current === soalId) {
        if (!pernahHasilRef.current) {
          restartKosongRef.current += 1
        }
        jadwalRestart(soalId)
      } else {
        setDengarSoalId((cur) => (cur === soalId ? null : cur))
        setInterimTeks('')
      }
    }
  }

  function mulaiRecognition(soalId: string, dariKlikUser: boolean) {
    if (listeningTargetRef.current !== soalId) return
    try {
      recRef.current?.abort()
    } catch {
      /* ignore */
    }
    recRef.current = null
    const rec = buatSpeechRecognition()
    if (!rec) {
      listeningTargetRef.current = null
      setDengarSoalId(null)
      setError('Peramban tidak mendukung input suara. Gunakan Chrome/Edge, atau ketik manual.')
      return
    }
    pasangHandler(rec, soalId)
    try {
      rec.start()
      recRef.current = rec
      setDengarSoalId(soalId)
      if (dariKlikUser) {
        setError('')
        setInfo('Mendengarkan… ucapkan jawaban siswa dengan jelas. Klik mikrofon lagi untuk berhenti.')
      }
    } catch (e) {
      try {
        rec.stop()
      } catch {
        /* ignore */
      }
      try {
        rec.start()
        recRef.current = rec
        setDengarSoalId(soalId)
      } catch (e2) {
        if (dariKlikUser) {
          listeningTargetRef.current = null
          setDengarSoalId(null)
          setError(e2 instanceof Error ? e2.message : 'Tidak bisa memulai input suara.')
        } else {
          jadwalRestart(soalId)
        }
      }
    }
  }

  async function mulaiDengar(soalId: string) {
    if (dengarSoalId === soalId || listeningTargetRef.current === soalId) {
      stopDengar()
      setInfo('')
      return
    }
    stopDengar()
    if (!buatSpeechRecognition()) {
      setError('Peramban tidak mendukung input suara. Gunakan Chrome/Edge, atau ketik manual.')
      return
    }
    listeningTargetRef.current = soalId
    pernahHasilRef.current = false
    restartKosongRef.current = 0
    setInterimTeks('')
    setDengarSoalId(soalId)
    setError('')
    setInfo('Menyiapkan mikrofon…')

    try {
      if (!izinMicRef.current) {
        await mintaIzinMikrofon()
        izinMicRef.current = true
      }
    } catch (e) {
      listeningTargetRef.current = null
      setDengarSoalId(null)
      const name = e instanceof DOMException ? e.name : ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError('Izin mikrofon ditolak. Izinkan mikrofon di pengaturan situs, lalu coba lagi.')
      } else if (name === 'NotFoundError') {
        setError('Tidak ada mikrofon terdeteksi di perangkat ini.')
      } else {
        setError(e instanceof Error ? e.message : 'Tidak bisa mengakses mikrofon.')
      }
      return
    }

    if (listeningTargetRef.current !== soalId) return
    mulaiRecognition(soalId, true)
  }

  async function perbaikiDikteSoal(s: SoalKuis) {
    if (!bolehAi) {
      setError('Perbaiki dikte AI hanya untuk akun yang diizinkan.')
      return
    }
    const mentah = typeof jawaban[s.id] === 'string' ? String(jawaban[s.id]).trim() : ''
    if (!mentah) {
      setError('Isi atau dikte jawaban dulu sebelum memperbaiki dengan AI.')
      return
    }
    setBusyDikteAi(s.id)
    setError('')
    setInfo('Memperbaiki teks dikte dengan AI…')
    try {
      const hasil = await perbaikiDikteDenganAi({
        teks: mentah,
        pertanyaan: teksPolos(s.teks),
        mapel: kuis.mapel,
        tipe: s.tipe === 'uraian' ? 'uraian' : 'isian',
      })
      setJawab(s.id, hasil.teks)
      setInfo('Teks dikte diperbaiki AI. Periksa lalu simpan bila sudah sesuai.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memperbaiki teks dikte.')
      setInfo('')
    } finally {
      setBusyDikteAi(null)
    }
  }

  function renderInput(s: SoalKuis) {


    const val = jawaban[s.id]
    if (s.tipe === 'pg') {
      return (
        <div className="mt-3 space-y-2">
          {(s.opsi || []).map((o) => {
            const aktif = val === o.id
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => setJawab(s.id, o.id)}
                className={`flex w-full min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  aktif
                    ? 'border-muh-500 bg-muh-50 ring-2 ring-muh-200'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold ${
                    aktif
                      ? 'border-muh-600 bg-muh-600 text-white'
                      : 'border-slate-300 bg-white text-slate-500'
                  }`}
                  aria-hidden
                >
                  {o.id.toUpperCase().slice(0, 1)}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-slate-800">{o.teks}</span>
                {o.gambarId ? (
                  <GambarSoal id={o.gambarId} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                ) : null}
              </button>
            )
          })}
        </div>
      )
    }
    if (s.tipe === 'pgk') {
      const arr = Array.isArray(val) ? (val as string[]) : []
      return (
        <div className="mt-3 space-y-2">
          {(s.opsi || []).map((o) => {
            const on = arr.includes(o.id)
            return (
              <button
                key={o.id}
                type="button"
                onClick={() => {
                  const next = on ? arr.filter((x) => x !== o.id) : [...arr, o.id]
                  setJawab(s.id, next)
                }}
                className={`flex w-full min-h-11 cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition ${
                  on
                    ? 'border-muh-500 bg-muh-50 ring-2 ring-muh-200'
                    : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <span
                  className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 text-[11px] font-bold ${
                    on
                      ? 'border-muh-600 bg-muh-600 text-white'
                      : 'border-slate-300 bg-white text-slate-400'
                  }`}
                  aria-hidden
                >
                  {on ? '✓' : ''}
                </span>
                <span className="min-w-0 flex-1 pt-0.5 text-slate-800">{o.teks}</span>
                {o.gambarId ? (
                  <GambarSoal id={o.gambarId} className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                ) : null}
              </button>
            )
          })}
        </div>
      )
    }
    if (s.tipe === 'bs') {
      const obj = (val && typeof val === 'object' && !Array.isArray(val) ? val : {}) as Record<
        string,
        boolean
      >
      return (
        <div className="mt-3 space-y-3">
          {(s.pernyataan || []).map((p) => {
            const v = obj[p.id]
            const pilihB = v === true
            const pilihS = v === false
            return (
              <div
                key={p.id}
                className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 sm:flex-row sm:items-center sm:gap-4"
              >
                <p className="min-w-0 flex-1 text-sm leading-snug text-slate-800">
                  {teksPolos(p.teks)}
                </p>
                <div
                  className="flex shrink-0 gap-2 self-end sm:self-center"
                  role="group"
                  aria-label={`Benar atau salah: ${teksPolos(p.teks).slice(0, 40)}`}
                >
                  <button
                    type="button"
                    onClick={() => setJawab(s.id, { ...obj, [p.id]: true })}
                    className={`inline-flex min-h-11 min-w-[3.25rem] items-center justify-center rounded-xl border-2 px-4 text-sm font-bold transition ${
                      pilihB
                        ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-emerald-300 hover:bg-emerald-50'
                    }`}
                    aria-pressed={pilihB}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    onClick={() => setJawab(s.id, { ...obj, [p.id]: false })}
                    className={`inline-flex min-h-11 min-w-[3.25rem] items-center justify-center rounded-xl border-2 px-4 text-sm font-bold transition ${
                      pilihS
                        ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:bg-rose-50'
                    }`}
                    aria-pressed={pilihS}
                  >
                    S
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )
    }
    if (s.tipe === 'jodoh') {
      const obj = (val && typeof val === 'object' && !Array.isArray(val) ? val : {}) as Record<
        string,
        string
      >
      const kananIds = (s.pasangan || []).map((p) => p.id)
      return (
        <div className="mt-3 space-y-3">
          {(s.pasangan || []).map((p) => (
            <div
              key={p.id}
              className="flex flex-col gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 sm:flex-row sm:items-center sm:gap-3"
            >
              <span className="min-w-0 flex-1 text-sm text-slate-800">{teksPolos(p.kiri)}</span>
              <select
                className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-muh-500 focus:outline-none focus:ring-2 focus:ring-muh-200 sm:max-w-xs"
                value={obj[p.id] || ''}
                onChange={(e) => setJawab(s.id, { ...obj, [p.id]: e.target.value })}
              >
                <option value="">— pilih —</option>
                {kananIds.map((id) => {
                  const pair = s.pasangan.find((x) => x.id === id)
                  return (
                    <option key={id} value={id}>
                      {pair ? teksPolos(pair.kanan) : id}
                    </option>
                  )
                })}
              </select>
            </div>
          ))}
        </div>
      )
    }
    // isian / uraian
    const teksIsian = typeof val === 'string' ? val : ''
    const sedangDengar = dengarSoalId === s.id
    return (
      <div className="mt-2 space-y-2">
        <div className="relative">
          <textarea
            rows={s.tipe === 'uraian' ? 4 : 2}
            className={`w-full rounded-lg border px-3 py-2 pr-12 text-sm shadow-sm focus:outline-none focus:ring-2 ${
              sedangDengar
                ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-200'
                : 'border-slate-300 focus:border-muh-500 focus:ring-muh-200'
            }`}
            value={teksIsian}
            onChange={(e) => setJawab(s.id, e.target.value)}
            placeholder={
              s.tipe === 'uraian'
                ? 'Jawaban uraian siswa… (ketik atau pakai mikrofon)'
                : 'Jawaban isian… (ketik atau pakai mikrofon)'
            }
          />
          {dukungSuara ? (
            <button
              type="button"
              title={sedangDengar ? 'Berhenti merekam' : 'Input suara (Bahasa Indonesia)'}
              aria-pressed={sedangDengar}
              onClick={() => mulaiDengar(s.id)}
              className={`absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-lg border text-sm transition ${
                sedangDengar
                  ? 'border-rose-500 bg-rose-600 text-white shadow animate-pulse'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-muh-300 hover:bg-muh-50 hover:text-muh-800'
              }`}
            >
              <span aria-hidden>{sedangDengar ? '■' : '🎤'}</span>
              <span className="sr-only">{sedangDengar ? 'Berhenti' : 'Mikrofon'}</span>
            </button>
          ) : null}
        </div>
        {sedangDengar ? (
          <div className="space-y-1">
            <p className="text-[11px] font-medium text-rose-700">
              Mendengarkan… klik tombol mikrofon lagi untuk berhenti.
            </p>
            {interimTeks ? (
              <p className="rounded-md bg-rose-50 px-2 py-1 text-[11px] text-rose-900">
                <span className="font-semibold">Mendengar: </span>
                {interimTeks}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">Ucapkan dengan jelas…</p>
            )}
          </div>
        ) : dukungSuara ? (
          <p className="text-[11px] text-slate-500">
            Tips: klik 🎤 lalu ucapkan jawaban siswa (Bahasa Indonesia). Butuh izin mikrofon + internet
            (layanan dikte Chrome/Edge). Bisa dikoreksi manual setelahnya.
          </p>
        ) : null}
        {bolehAi && teksIsian.trim() ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busyDikteAi === s.id || busy || !!dengarSoalId}
              onClick={() => void perbaikiDikteSoal(s)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-300 bg-violet-50 px-2.5 py-1.5 text-[11px] font-medium text-violet-900 hover:bg-violet-100 disabled:opacity-50"
              title="Rapikan ejaan/istilah hasil dikte (AI, token kecil)"
            >
              {busyDikteAi === s.id ? 'Memperbaiki…' : '✨ Perbaiki dikte AI'}
            </button>
            <span className="text-[10px] text-slate-500">Hanya akun AI · tidak mengubah makna jawaban</span>
          </div>
        ) : null}
        <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
          Skor (opsional, maks {s.poin}
          {bolehAi ? ', bisa dari AI' : ''})
          <input
            type="number"
            min={0}
            max={Number(s.poin) || 1}
            step={0.5}
            className="w-20 rounded border border-slate-300 px-2 py-1"
            value={skorOverride[s.id] ?? ''}
            onChange={(e) => {
              const v = e.target.value
              setSkorOverride((prev) => {
                const n = { ...prev }
                if (v === '') delete n[s.id]
                else n[s.id] = Number(v)
                return n
              })
            }}
          />
          {lastJawabanId && skorOverride[s.id] !== undefined && (
            <button
              type="button"
              className="rounded border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-muh-700 hover:bg-muh-50"
              disabled={busy}
              onClick={() => {
                void (async () => {
                  setBusy(true)
                  setError('')
                  try {
                    await simpanNilaiManual({
                      jawabanId: lastJawabanId,
                      soalId: s.id,
                      skor: Number(skorOverride[s.id]),
                    })
                    setInfo(`Skor soal ${s.poin} poin disimpan.`)
                    const map = await muatStatus()
                    const j = siswaId ? map.get(siswaId) : undefined
                    if (j) {
                      setLastSkor({
                        skor: j.skorOtomatis,
                        total: j.totalPoin,
                        percobaan: j.percobaan,
                      })
                    }
                    onTersimpan?.()
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'Gagal menyimpan skor.')
                  } finally {
                    setBusy(false)
                  }
                })()
              }}
            >
              Simpan skor ini
            </button>
          )}
        </label>
      </div>
    )
  }

  const totalSiswa = siswaList?.length ?? 0
  const sudahInput = ringkasJawaban.size
  const statusSiswaAktif = siswaId ? ringkasJawaban.get(siswaId) : undefined

  return (
    <div className="space-y-4 pb-28">
      {!bolehInput && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="status">
          Kuis ini masih berstatus <b>Draf</b>. Ubah ke «Aktif guru» (siswa tidak melihat) atau «Aktif siswa»
          di daftar kuis sebelum memasukkan hasil.
        </div>
      )}
      {/* Header + pilih siswa */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900">Input jawaban offline</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Guru memasukkan jawaban siswa. Sistem menilai otomatis dengan kunci di server.
              Uraian / skor khusus bisa diisi manual
              {bolehAi ? ' atau dibantu AI setelah ada dokumen jawaban tersimpan.' : '.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px]">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">
              {sudahInput}/{totalSiswa} siswa sudah diinput
            </span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 font-semibold text-slate-600">
              {soal.length} soal · {kuis.totalPoin ?? 0} poin
            </span>
          </div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-slate-600">Cari siswa</span>
            <input
              type="search"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-muh-500 focus:outline-none focus:ring-2 focus:ring-muh-200"
              placeholder="Ketik nama…"
              value={cari}
              onChange={(e) => setCari(e.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm">
            <span className="text-xs font-semibold text-slate-600">Siswa (kelas {kuis.kelas})</span>
            <select
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm"
              value={siswaId}
              onChange={(e) => pilihSiswa(e.target.value)}
            >
              <option value="">— pilih siswa —</option>
              {siswaTerfilter.map((s) => {
                const j = ringkasJawaban.get(s.id)
                const label = j
                  ? `${s.nama} · ✓ ${formatSkor100(j.skorOtomatis, j.totalPoin)}/100`
                  : s.nama
                return (
                  <option key={s.id} value={s.id}>
                    {label}
                  </option>
                )
              })}
            </select>
          </label>
        </div>

        {statusSiswaAktif && modeEditTersimpan && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <span className="font-semibold">Data tersimpan dimuat</span>
            <span>
              skor {formatSkor100(statusSiswaAktif.skorOtomatis, statusSiswaAktif.totalPoin)}
              /100 · percobaan #{statusSiswaAktif.percobaan}
              {statusSiswaAktif.sumber === 'offline' ? ' · offline' : ''}
            </span>
            <button
              type="button"
              className="ml-auto rounded-lg border border-amber-300 bg-white px-2 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
              onClick={() => mulaiPercobaanBaru()}
            >
              Kosongkan → percobaan baru
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {info}
        </div>
      )}

      {siswaId && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-800">{siswaNama}</p>
              <p className="text-[11px] text-slate-500">
                {sudahIsiCount}/{soal.length} soal terisi
                {lastJawabanId ? ` · id jawaban ${lastJawabanId.slice(0, 8)}…` : ' · belum tersimpan'}
              </p>
            </div>
            <div className="h-2 w-40 max-w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-muh-500 transition-all"
                style={{
                  width: `${soal.length ? Math.round((sudahIsiCount / soal.length) * 100) : 0}%`,
                }}
              />
            </div>
          </div>

          <ol className="space-y-3">
            {soalCetak.map(({ s, no }) => {
              const terisi = soalTerisi(s.id)
              return (
                <li
                  key={s.id}
                  className={
                    'overflow-hidden rounded-2xl border bg-white shadow-sm ' +
                    (terisi ? 'border-emerald-200' : 'border-slate-200')
                  }
                >
                  <div
                    className={
                      'border-b px-4 py-2.5 ' +
                      (terisi ? 'border-emerald-100 bg-emerald-50/60' : 'border-slate-100 bg-slate-50/80')
                    }
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                        {no}
                      </span>
                      <span className="inline-flex rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-600">
                        {NAMA_TIPE[s.tipe as TipeSoal] ?? s.tipe}
                      </span>
                      <span className="text-xs text-slate-400">{s.poin} poin</span>
                      {terisi && (
                        <span className="ml-auto text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                          terisi
                        </span>
                      )}
                    </div>
                    <div className="mt-1.5 text-sm text-slate-800">
                      <RichView html={s.teks} className="soal-rich-view--compact" />
                      {!s.teks && <span className="text-slate-400">(tanpa teks)</span>}
                    </div>
                    {s.gambarId ? (
                      <div className="mt-2">
                        <GambarSoal id={s.gambarId} className="max-h-40 rounded-lg object-contain" />
                      </div>
                    ) : null}
                  </div>
                  <div className="px-4 py-3">{renderInput(s)}</div>
                </li>
              )
            })}
          </ol>
        </>
      )}

      {hasilAi && (
        <div className="rounded-2xl border border-muh-100 bg-muh-50/30 p-4 text-sm">
          <p className="font-semibold text-muh-900">
            Saran AI
            {hasilAi.biaya ? (
              <span className="ml-2 text-[11px] font-normal text-slate-500">
                mutu {hasilAi.kualitas} · biaya {teksBiaya(hasilAi.biaya)}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-slate-700">{hasilAi.ringkasSiswa}</p>
          <div className="mt-2">
            <UmpanBalikAiSiswa hasil={hasilAi} />
          </div>
          <ul className="mt-2 space-y-2 text-xs text-slate-600">
            {hasilAi.penilaian.map((p) => (
              <li key={p.soalId}>
                Soal {p.no}: <strong>{p.skor}/{p.poinMaks}</strong> — {p.alasan}
                <CatatanPenilaianAi p={p} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Sticky action bar */}
      {siswaId && (
        <div className="fixed bottom-0 left-0 right-0 z-20 border-t border-slate-200 bg-white/95 px-4 py-3 shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur sm:static sm:rounded-2xl sm:border sm:shadow-sm sm:backdrop-blur-none">
          {/* justify-start + tanpa mx-auto: tetap kiri di semua tingkat zoom */}
          <div className="flex w-full flex-wrap items-center justify-start gap-2">
            <button
              type="button"
              className="lms-btn-primary text-sm"
              disabled={busy}
              onClick={() => void simpan()}
            >
              {busy ? 'Menyimpan & menilai…' : 'Simpan & nilai otomatis'}
            </button>
            {bolehAi && <PilihKualitasAi />}
            {bolehAi && (
              <button
                type="button"
                className="lms-btn-secondary text-sm"
                disabled={busyAi || !lastJawabanId}
                onClick={() => void bantuNilaiAi()}
                title={
                  !lastJawabanId
                    ? 'Simpan dulu atau pilih siswa yang sudah diinput agar AI bisa membaca jawaban'
                    : 'AI menilai isian/uraian vs kunci'
                }
              >
                {busyAi ? 'AI menilai…' : 'Bantu nilai AI (isian/uraian)'}
              </button>
            )}
            {hasilAi && bolehAi && lastJawabanId && (
              <button
                type="button"
                className="lms-btn-primary text-sm"
                disabled={busy}
                onClick={() => void terapkanSkorAi()}
              >
                Terapkan skor AI ke nilai
              </button>
            )}
            {lastSkor && (
              <button
                type="button"
                className="lms-btn-secondary text-sm"
                disabled={busy}
                onClick={() => {
                  const idx = siswaTerfilter.findIndex((s) => s.id === siswaId)
                  const next =
                    siswaTerfilter.slice(idx + 1).find((s) => !ringkasJawaban.has(s.id)) ??
                    siswaTerfilter.find((s) => !ringkasJawaban.has(s.id) && s.id !== siswaId)
                  if (next) pilihSiswa(next.id)
                  else {
                    setSiswaId('')
                    setJawaban({})
                    setSkorOverride({})
                    setLastJawabanId(null)
                    setLastSkor(null)
                    setModeEditTersimpan(false)
                    setInfo('Semua siswa di daftar sudah diinput (atau tidak ada yang tersisa).')
                  }
                }}
              >
                Siswa berikutnya (belum diinput)
              </button>
            )}
            <button
              type="button"
              className="text-sm font-medium text-slate-500 hover:text-slate-800"
              disabled={busy}
              onClick={() => mulaiPercobaanBaru()}
            >
              Kosongkan form
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
