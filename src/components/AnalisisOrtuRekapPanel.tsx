/**
 * Panel di tab «Publikasi ke portal» (Rekap TKA):
 * pratinjau analisis satu siswa + publikasikan analisis (satu / batch kelas).
 *
 * ANTIREGRESI §Tka.AnalisisOrtu
 */
import { useMemo, useState } from 'react'
import type { KuisLms, TahapTryOutTka } from '../types/kuis'
import type { BarisRekapTka } from '../types/rekapTka'
import type { TkaAnalisisOrtuDok } from '../types/tkaAnalisisOrtu'
import {
  daftarJawabanKuisMultiKelas,
  ringkasPerSiswa,
  type JawabanKuis,
} from '../lib/jawabanKuis'
import {
  adalahMapelTka,
  type MapelTkaNama,
  LABEL_MAPEL_TKA,
} from '../lib/tkaAkses'
import {
  bangunDokAnalisisOrtu,
  mapelTkaKeOrtu,
  muatAnalisisOrtu,
  simpanAnalisisOrtu,
} from '../lib/tkaAnalisisOrtu'
import { NAMA_TAHAP_TRYOUT_TKA } from '../types/kuis'
import AnalisisOrtuPratinjauModal from './AnalisisOrtuPratinjauModal'

type Props = {
  tahap: TahapTryOutTka
  /** Kelas yang sedang dipilih untuk publish (6A/6B). */
  kelas: string
  baris: BarisRekapTka[]
  kuisPerMapel: Record<MapelTkaNama, KuisLms[]> | null
  mapelTahap: readonly MapelTkaNama[]
}

function pilihKuisUtama(list: KuisLms[] | undefined): KuisLms | null {
  if (!list?.length) return null
  // Prefer aktif_siswa / aktif, lalu paling banyak soal
  const sorted = [...list].sort((a, b) => {
    const sa = a.statusKuis === 'aktif_siswa' || a.aktif ? 1 : 0
    const sb = b.statusKuis === 'aktif_siswa' || b.aktif ? 1 : 0
    if (sb !== sa) return sb - sa
    return (b.jumlahSoal || 0) - (a.jumlahSoal || 0)
  })
  return sorted[0] ?? null
}

export default function AnalisisOrtuRekapPanel({
  tahap,
  kelas,
  baris,
  kuisPerMapel,
  mapelTahap,
}: Props) {
  const siswaKelas = useMemo(
    () => baris.filter((r) => r.kelas.toUpperCase() === String(kelas).toUpperCase()),
    [baris, kelas],
  )

  const [siswaId, setSiswaId] = useState('')
  const [open, setOpen] = useState(false)
  const [dok, setDok] = useState<TkaAnalisisOrtuDok | null>(null)
  const [mode, setMode] = useState<'pratinjau' | 'draf' | 'published'>('pratinjau')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pesan, setPesan] = useState('')
  const [batchLog, setBatchLog] = useState('')

  const siswaAktif = siswaKelas.find((s) => s.siswaId === siswaId) || null

  async function kumpulkanMapelInput(
    siswa: BarisRekapTka,
  ): Promise<
    Array<{ mapelTka: MapelTkaNama; jawaban: JawabanKuis; soalList: KuisLms['soal'] }>
  > {
    const out: Array<{
      mapelTka: MapelTkaNama
      jawaban: JawabanKuis
      soalList: KuisLms['soal']
    }> = []

    for (const mapel of mapelTahap) {
      if (!adalahMapelTka(mapel) || !mapelTkaKeOrtu(mapel)) continue
      const kuis = pilihKuisUtama(kuisPerMapel?.[mapel])
      if (!kuis?.id || !(kuis.soal?.length)) continue

      // Prefer kuisId dari sel rekap bila ada
      const refId = siswa.perMapel[mapel]?.kuisId
      const kuisPakai =
        refId && kuisPerMapel?.[mapel]?.find((k) => k.id === refId)
          ? kuisPerMapel[mapel].find((k) => k.id === refId)!
          : kuis

      const list = await daftarJawabanKuisMultiKelas(
        kuisPakai.id,
        [siswa.kelas],
        kuisPakai.mapel,
      )
      const ringkas = ringkasPerSiswa(list)
      const j = ringkas.find(
        (x) => x.siswaId === siswa.siswaId || x.siswaUid === siswa.siswaId,
      )
      if (!j) continue
      out.push({
        mapelTka: mapel,
        jawaban: j,
        soalList: kuisPakai.soal ?? [],
      })
    }
    return out
  }

  async function bukaPratinjau() {
    setError('')
    setPesan('')
    setBatchLog('')
    if (!siswaAktif) {
      setError('Pilih siswa terlebih dahulu.')
      return
    }
    setBusy(true)
    try {
      const mapelInput = await kumpulkanMapelInput(siswaAktif)
      if (!mapelInput.length) {
        setError(
          'Tidak ada jawaban LMS untuk siswa ini pada mapel tahap ini. Analisis hanya dari kuis LMS (bukan nilai impor manual murni tanpa butir).',
        )
        setBusy(false)
        return
      }
      const built = await bangunDokAnalisisOrtu({
        kelas: siswaAktif.kelas,
        tahap,
        siswaId: siswaAktif.siswaId,
        siswaNama: siswaAktif.siswaNama,
        mapelInput,
        status: 'draf',
      })
      setDok(built)
      setMode('pratinjau')
      setOpen(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal membangun pratinjau.')
    } finally {
      setBusy(false)
    }
  }

  async function handleSimpanDraf() {
    if (!siswaAktif) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      const mapelInput = await kumpulkanMapelInput(siswaAktif)
      if (!mapelInput.length) throw new Error('Tidak ada jawaban LMS untuk disimpan.')
      const built = await bangunDokAnalisisOrtu({
        kelas: siswaAktif.kelas,
        tahap,
        siswaId: siswaAktif.siswaId,
        siswaNama: siswaAktif.siswaNama,
        mapelInput,
        status: 'draf',
      })
      const saved = await simpanAnalisisOrtu(built, { status: 'draf' })
      setDok(saved)
      setMode('draf')
      setPesan('Draf analisis tersimpan (belum ke portal).')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan draf.')
    } finally {
      setBusy(false)
    }
  }

  async function handlePublikasikan() {
    if (!siswaAktif) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      const mapelInput = await kumpulkanMapelInput(siswaAktif)
      if (!mapelInput.length) throw new Error('Tidak ada jawaban LMS untuk dipublikasikan.')
      const built = await bangunDokAnalisisOrtu({
        kelas: siswaAktif.kelas,
        tahap,
        siswaId: siswaAktif.siswaId,
        siswaNama: siswaAktif.siswaNama,
        mapelInput,
        status: 'published',
      })
      const saved = await simpanAnalisisOrtu(built, { status: 'published' })
      setDok(saved)
      setMode('published')
      setPesan('Analisis dipublikasikan ke portal untuk siswa ini.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mempublikasikan.')
    } finally {
      setBusy(false)
    }
  }

  async function handleMuatTersimpan() {
    if (!siswaAktif) return
    setBusy(true)
    setError('')
    setPesan('')
    try {
      const tersimpan = await muatAnalisisOrtu(siswaAktif.kelas, tahap, siswaAktif.siswaId)
      if (!tersimpan) {
        setError('Belum ada draf/published untuk siswa ini.')
        return
      }
      setDok(tersimpan)
      setMode(tersimpan.published ? 'published' : 'draf')
      setOpen(true)
      setPesan(tersimpan.published ? 'Snapshot published.' : 'Snapshot draf.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat.')
    } finally {
      setBusy(false)
    }
  }

  async function handleBatchPublish() {
    if (
      !window.confirm(
        `Publikasikan analisis jawaban untuk semua siswa kelas ${kelas} tahap ${tahap} yang punya jawaban LMS?\n` +
          `Jumlah roster filter: ${siswaKelas.length}.`,
      )
    ) {
      return
    }
    setBusy(true)
    setError('')
    setPesan('')
    setBatchLog('')
    let ok = 0
    let skip = 0
    let gagal = 0
    const detail: string[] = []
    try {
      for (const s of siswaKelas) {
        try {
          const mapelInput = await kumpulkanMapelInput(s)
          if (!mapelInput.length) {
            skip++
            continue
          }
          const built = await bangunDokAnalisisOrtu({
            kelas: s.kelas,
            tahap,
            siswaId: s.siswaId,
            siswaNama: s.siswaNama,
            mapelInput,
            status: 'published',
          })
          await simpanAnalisisOrtu(built, { status: 'published' })
          ok++
        } catch (e) {
          gagal++
          detail.push(
            `${s.siswaNama}: ${e instanceof Error ? e.message : 'gagal'}`,
          )
        }
      }
      setPesan(
        `Batch selesai: ${ok} dipublikasikan, ${skip} dilewati (tanpa jawaban LMS), ${gagal} gagal.`,
      )
      if (detail.length) setBatchLog(detail.slice(0, 8).join('\n'))
    } finally {
      setBusy(false)
    }
  }

  const mapelLabel = mapelTahap.map((m) => LABEL_MAPEL_TKA[m]).join(', ')

  return (
    <div className="tka-rekap-publikasi mt-4 border-t border-slate-200 pt-4">
      <p className="tka-rekap-publikasi-judul">Analisis jawaban ke portal</p>
      <p className="tka-rekap-publikasi-desc">
        Tampilan per-soal (jawaban ananda, kunci, pembahasan) di portal orang tua — terpisah dari
        publikasi skor/ranking. Sumber: kuis LMS tahap{' '}
        <strong>{NAMA_TAHAP_TRYOUT_TKA[tahap]}</strong> ({mapelLabel}). Kelas aktif:{' '}
        <strong>{kelas || '—'}</strong>.
      </p>

      <div className="tka-rekap-publikasi-form flex flex-wrap items-end gap-3">
        <label className="tka-rekap-field min-w-[12rem] flex-1">
          <span>Siswa (pratinjau / satu orang)</span>
          <select
            className="lms-input"
            value={siswaId}
            onChange={(e) => setSiswaId(e.target.value)}
          >
            <option value="">— pilih siswa —</option>
            {siswaKelas.map((s) => (
              <option key={s.siswaId} value={s.siswaId}>
                {s.siswaNama}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="lms-btn-secondary text-sm"
          disabled={busy || !siswaId}
          onClick={() => void bukaPratinjau()}
        >
          {busy ? 'Memuat…' : 'Pratinjau analisis'}
        </button>
        <button
          type="button"
          className="lms-btn-secondary text-sm"
          disabled={busy || !siswaId}
          onClick={() => void handleMuatTersimpan()}
        >
          Lihat yang tersimpan
        </button>
        <button
          type="button"
          className="lms-btn-primary text-sm"
          disabled={busy || siswaKelas.length === 0}
          onClick={() => void handleBatchPublish()}
          title="Publikasikan analisis untuk semua siswa kelas ini yang punya jawaban LMS"
        >
          Publikasikan analisis kelas {kelas}
        </button>
      </div>

      {error ? (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">
          {error}
        </p>
      ) : null}
      {pesan ? (
        <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">
          {pesan}
        </p>
      ) : null}
      {batchLog ? (
        <pre className="mt-2 max-h-32 overflow-auto rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
          {batchLog}
        </pre>
      ) : null}

      <p className="mt-2 text-xs text-slate-500">
        Tips: pratinjau dulu satu siswa, lalu batch kelas. Siswa tanpa attempt LMS dilewati.
        Publish skor (atas) dan publish analisis (panel ini) saling independen.
      </p>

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
        onMuatTersimpan={() => void handleMuatTersimpan()}
      />
    </div>
  )
}
