/**
 * Tombol + logika: bangun snapshot analisis ortu dari kuis TKA + jawaban siswa,
 * pratinjau, simpan draf, publikasikan, tarik, lihat yang tersimpan.
 *
 * Dipakai di HasilKuisPanel (detail satu siswa) untuk mapel TKA.
 *
 * ANTIREGRESI §Tka.AnalisisOrtu
 */
import { useState } from 'react'
import type { KuisLms } from '../types/kuis'
import type { JawabanKuis } from '../lib/jawabanKuis'
import { adalahMapelTka, type MapelTkaNama } from '../lib/tkaAkses'
import {
  bangunDokAnalisisOrtu,
  mapelTkaKeOrtu,
  muatAnalisisOrtu,
  simpanAnalisisOrtu,
  tarikAnalisisOrtu,
} from '../lib/tkaAnalisisOrtu'
import type { TkaAnalisisOrtuDok } from '../types/tkaAnalisisOrtu'
import AnalisisOrtuPratinjauModal from './AnalisisOrtuPratinjauModal'

type Props = {
  kuis: KuisLms
  /** Attempt terbaru siswa (wajib ada jawaban). */
  jawaban: JawabanKuis
  /** Kelas rombel siswa (bukan kelas bank «6»). */
  kelasSiswa: string
  className?: string
}

export default function AnalisisOrtuPratinjauTombol({
  kuis,
  jawaban,
  kelasSiswa,
  className,
}: Props) {
  const [open, setOpen] = useState(false)
  const [dok, setDok] = useState<TkaAnalisisOrtuDok | null>(null)
  const [mode, setMode] = useState<'pratinjau' | 'draf' | 'published'>('pratinjau')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pesan, setPesan] = useState('')
  const [btnError, setBtnError] = useState('')

  if (!adalahMapelTka(kuis.mapel)) return null
  const mapelTka = kuis.mapel as MapelTkaNama
  if (!mapelTkaKeOrtu(mapelTka)) return null

  const tahap = kuis.tahapTryOutTka
  if (!tahap) return null

  const kelas = (kelasSiswa || jawaban.kelas || kuis.kelas || '').toUpperCase()

  async function bangunDariAttempt(): Promise<TkaAnalisisOrtuDok> {
    const siswaId = jawaban.siswaId || jawaban.siswaUid || ''
    if (!siswaId) throw new Error('Siswa belum punya ID yang valid.')
    return bangunDokAnalisisOrtu({
      kelas,
      tahap: tahap!,
      siswaId,
      siswaNama: jawaban.siswaNama || 'Siswa',
      mapelInput: [
        {
          mapelTka,
          jawaban,
          soalList: kuis.soal ?? [],
        },
      ],
      status: 'draf',
    })
  }

  async function bukaPratinjau() {
    setBtnError('')
    setError('')
    setPesan('')
    setBusy(true)
    try {
      const built = await bangunDariAttempt()
      setDok(built)
      setMode('pratinjau')
      setOpen(true)
    } catch (e) {
      setBtnError(e instanceof Error ? e.message : 'Gagal membangun pratinjau.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSimpanDraf() {
    if (!dok) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      // Selalu bangun ulang dari attempt agar data terbaru
      const built = await bangunDariAttempt()
      const saved = await simpanAnalisisOrtu(built, { status: 'draf' })
      setDok(saved)
      setMode('draf')
      setPesan('Draf tersimpan. Belum terlihat di portal orang tua.')
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Gagal menyimpan draf. Pastikan rules Firestore sudah di-deploy.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handlePublikasikan() {
    if (!dok) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      const built = await bangunDariAttempt()
      const saved = await simpanAnalisisOrtu(built, { status: 'published' })
      setDok(saved)
      setMode('published')
      setPesan('Analisis dipublikasikan. Orang tua dapat melihatnya di portal (setelah tab portal siap).')
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Gagal mempublikasikan. Pastikan rules Firestore sudah di-deploy.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleTarik() {
    if (!dok) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      await tarikAnalisisOrtu(dok.kelas, dok.tahap, dok.siswaId)
      const ulang = await muatAnalisisOrtu(dok.kelas, dok.tahap, dok.siswaId)
      setDok(ulang)
      setMode(ulang?.status === 'published' ? 'published' : 'draf')
      setPesan('Analisis ditarik dari portal. Data draf tetap tersimpan.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menarik dari portal.')
    } finally {
      setBusy(false)
    }
  }

  async function handleMuatTersimpan() {
    setBusy(true)
    setError('')
    setPesan('')
    try {
      const siswaId = jawaban.siswaId || jawaban.siswaUid || ''
      if (!siswaId) throw new Error('Siswa belum punya ID yang valid.')
      const tersimpan = await muatAnalisisOrtu(kelas, tahap!, siswaId)
      if (!tersimpan) {
        setError('Belum ada draf/published untuk siswa ini. Simpan draf atau publikasikan dulu.')
        return
      }
      setDok(tersimpan)
      setMode(tersimpan.published ? 'published' : 'draf')
      setPesan(
        tersimpan.published
          ? 'Menampilkan snapshot yang sedang published di portal.'
          : 'Menampilkan draf yang tersimpan.',
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat data tersimpan.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className={className || 'lms-btn-secondary text-xs'}
        onClick={() => void bukaPratinjau()}
        title="Pratinjau, simpan draf, atau publikasikan analisis per soal ke portal orang tua"
      >
        Pratinjau analisis ortu
      </button>
      {btnError ? <span className="text-[11px] text-red-700">{btnError}</span> : null}
      <AnalisisOrtuPratinjauModal
        open={open}
        onClose={() => setOpen(false)}
        dok={dok}
        mode={mode}
        busy={busy}
        error={error}
        pesan={pesan}
        onSimpanDraf={() => void handleSimpanDraf()}
        onPublikasikan={() => void handlePublikasikan()}
        onTarik={() => void handleTarik()}
        onMuatTersimpan={() => void handleMuatTersimpan()}
      />
    </>
  )
}
