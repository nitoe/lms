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
  daftarAnalisisOrtuKelas,
  lengkapiTipeMateriSoalList,
  mapelTkaKeOrtu,
  muatAnalisisOrtu,
  simpanAnalisisOrtu,
  tarikAnalisisOrtu,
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

function normNama(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Cocokkan baris rekap dengan dokumen jawaban (id / uid / nama). */
function cocokSiswaJawaban(siswa: BarisRekapTka, j: JawabanKuis): boolean {
  const id = String(siswa.siswaId || '')
  if (id && (j.siswaId === id || j.siswaUid === id)) return true
  const n1 = normNama(siswa.siswaNama)
  const n2 = normNama(j.siswaNama)
  if (n1 && n2 && n1 === n2) return true
  return false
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

  /**
   * Cache jawaban per kuisId+kelas agar batch tidak query ulang 26×.
   * Materi dilengkapi sekali per kuis (tanpa tulis berulang ke lms_kuis di loop siswa).
   */
  const cacheJawaban = new Map<string, JawabanKuis[]>()
  const cacheSoalMateri = new Map<string, KuisLms['soal']>()

  async function jawabanUntukKuis(
    kuisId: string,
    kelasSiswa: string,
    mapel: string,
  ): Promise<JawabanKuis[]> {
    const key = `${kuisId}|${String(kelasSiswa).toUpperCase()}|${mapel}`
    if (cacheJawaban.has(key)) return cacheJawaban.get(key)!
    const list = await daftarJawabanKuisMultiKelas(kuisId, [kelasSiswa], mapel)
    const ringkas = ringkasPerSiswa(list)
    cacheJawaban.set(key, ringkas)
    return ringkas
  }

  async function soalDenganMateri(kuis: KuisLms): Promise<KuisLms['soal']> {
    if (cacheSoalMateri.has(kuis.id)) return cacheSoalMateri.get(kuis.id)!
    const mentah = kuis.soal ?? []
    // Jangan simpanKeKuis di batch loop — hindari race updateDoc 26× ke dokumen sama.
    const { soal } = await lengkapiTipeMateriSoalList(mentah)
    cacheSoalMateri.set(kuis.id, soal)
    return soal
  }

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

      const refId = siswa.perMapel[mapel]?.kuisId
      const kuisPakai =
        refId && kuisPerMapel?.[mapel]?.find((k) => k.id === refId)
          ? kuisPerMapel[mapel].find((k) => k.id === refId)!
          : kuis

      const ringkas = await jawabanUntukKuis(
        kuisPakai.id,
        siswa.kelas,
        kuisPakai.mapel,
      )
      const j = ringkas.find((x) => cocokSiswaJawaban(siswa, x))
      if (!j) continue
      const soalList = await soalDenganMateri(kuisPakai)
      out.push({
        mapelTka: mapel,
        jawaban: j,
        soalList,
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

  async function handleTarikAnalisis() {
    if (!siswaAktif) return
    if (
      !window.confirm(
        `Tarik analisis ${siswaAktif.siswaNama} dari portal?\nOrang tua tidak lagi melihat analisis (status draf).`,
      )
    ) {
      return
    }
    setBusy(true)
    setError('')
    setPesan('')
    try {
      await tarikAnalisisOrtu(siswaAktif.kelas, tahap, siswaAktif.siswaId)
      const tersimpan = await muatAnalisisOrtu(siswaAktif.kelas, tahap, siswaAktif.siswaId)
      if (tersimpan) {
        setDok(tersimpan)
        setMode('draf')
      }
      setPesan('Analisis ditarik dari portal (status draf).')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menarik analisis.')
    } finally {
      setBusy(false)
    }
  }

  async function handleBatchTarik() {
    if (
      !window.confirm(
        `Tarik SEMUA analisis published kelas ${kelas} tahap ${NAMA_TAHAP_TRYOUT_TKA[tahap] || tahap} dari portal?\nOrang tua tidak lagi melihat analisis untuk siswa yang ditarik.`,
      )
    ) {
      return
    }
    setBusy(true)
    setError('')
    setPesan('')
    setBatchLog('')
    let ok = 0
    let gagal = 0
    const detail: string[] = []
    try {
      // Query dokumen published di kelas×tahap — jangan andalkan roster + id siswa (bisa beda format).
      const publishedList = await daftarAnalisisOrtuKelas(kelas, tahap, {
        hanyaPublished: true,
      })
      if (!publishedList.length) {
        setPesan(
          `Tidak ada analisis berstatus published untuk kelas ${kelas} tahap ${NAMA_TAHAP_TRYOUT_TKA[tahap] || tahap}. Cek tahap/kelas filter, atau publish dulu.`,
        )
        return
      }
      for (const d of publishedList) {
        try {
          await tarikAnalisisOrtu(d.kelas, tahap, d.siswaId)
          ok++
        } catch (e) {
          gagal++
          detail.push(`${d.siswaNama || d.siswaId}: ${e instanceof Error ? e.message : 'gagal'}`)
        }
      }
      setPesan(
        `Tarik batch: ${ok} ditarik dari ${publishedList.length} published, ${gagal} gagal.`,
      )
      if (detail.length) setBatchLog(detail.slice(0, 8).join('\n'))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat daftar analisis published.')
    } finally {
      setBusy(false)
    }
  }

  async function handleBatchPublish() {
    if (
      !window.confirm(
        `Publikasikan analisis jawaban untuk semua siswa kelas ${kelas} tahap ${NAMA_TAHAP_TRYOUT_TKA[tahap] || tahap} yang punya jawaban LMS?\n` +
          `Jumlah roster filter: ${siswaKelas.length}.`,
      )
    ) {
      return
    }
    setBusy(true)
    setError('')
    setPesan('')
    setBatchLog('')
    // Reset cache tiap batch
    cacheJawaban.clear()
    cacheSoalMateri.clear()
    let ok = 0
    let skip = 0
    let gagal = 0
    const detail: string[] = []
    try {
      // Diagnostik: berapa jawaban terambil per kuis utama
      const diag: string[] = []
      for (const mapel of mapelTahap) {
        const kuis = pilihKuisUtama(kuisPerMapel?.[mapel])
        if (!kuis?.id) {
          diag.push(`${LABEL_MAPEL_TKA[mapel] || mapel}: tidak ada kuis tahap`)
          continue
        }
        const ringkas = await jawabanUntukKuis(kuis.id, kelas, kuis.mapel)
        diag.push(
          `${LABEL_MAPEL_TKA[mapel] || mapel}: ${ringkas.length} jawaban di kuis «${kuis.judul || kuis.id}»`,
        )
      }

      for (const s of siswaKelas) {
        try {
          const mapelInput = await kumpulkanMapelInput(s)
          if (!mapelInput.length) {
            skip++
            if (detail.length < 12) {
              detail.push(`${s.siswaNama}: tidak cocok dengan jawaban LMS (id/nama)`)
            }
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
      setBatchLog([...diag, ...detail].slice(0, 16).join('\n'))
    } finally {
      setBusy(false)
    }
  }

  const mapelLabel = mapelTahap.map((m) => LABEL_MAPEL_TKA[m]).join(', ')

  return (
    <section className="tka-pub-card tka-pub-card--analisis" aria-labelledby="tka-pub-analisis-judul">
      <header className="tka-pub-card-head">
        <span className="tka-pub-step tka-pub-step--2">2</span>
        <div className="min-w-0 flex-1">
          <h3 id="tka-pub-analisis-judul" className="tka-pub-card-title">
            Analisis jawaban per soal
          </h3>
          <p className="tka-pub-card-sub">
            Tampilan per soal di portal: jawaban ananda, kunci, pembahasan.
            <strong> Terpisah</strong> dari kiriman nilai/ranking di langkah 1.
            Sumber: kuis LMS {NAMA_TAHAP_TRYOUT_TKA[tahap]}
            {mapelLabel ? ` (${mapelLabel})` : ''}
            . Kelas aktif: <strong>{kelas || '—'}</strong>.
          </p>
        </div>
      </header>

      <div className="tka-pub-card-body">
        <div className="tka-pub-alur">
          <span className="tka-pub-alur-item">
            <span className="tka-pub-alur-no">A</span>
            Pilih satu siswa → Pratinjau
          </span>
          <span className="tka-pub-alur-arrow" aria-hidden>
            →
          </span>
          <span className="tka-pub-alur-item">
            <span className="tka-pub-alur-no">B</span>
            Cocok? Kirim satu / seluruh kelas
          </span>
        </div>

        <div className="tka-rekap-publikasi-form">
          <label className="tka-rekap-field min-w-[14rem] flex-1">
            <span>Siswa untuk pratinjau</span>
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
          <div className="tka-pub-actions">
            <button
              type="button"
              className="lms-btn-secondary text-sm"
              disabled={busy || !siswaId}
              onClick={() => void bukaPratinjau()}
            >
              {busy ? 'Memuat…' : 'Pratinjau'}
            </button>
            <button
              type="button"
              className="lms-btn-secondary text-sm"
              disabled={busy || !siswaId}
              onClick={() => void handleMuatTersimpan()}
              title="Buka draf atau yang sudah live di portal untuk siswa ini"
            >
              Lihat tersimpan
            </button>
            <button
              type="button"
              className="lms-btn-primary text-sm"
              disabled={busy || siswaKelas.length === 0}
              onClick={() => void handleBatchPublish()}
              title="Publikasikan analisis semua siswa kelas ini yang punya jawaban LMS"
            >
              Kirim analisis kelas {kelas}
            </button>
            <button
              type="button"
              className="lms-btn-secondary text-sm"
              disabled={busy || siswaKelas.length === 0}
              onClick={() => void handleBatchTarik()}
              title="Tarik analisis published kelas ini dari portal (status → draf)"
            >
              Tarik analisis kelas {kelas}
            </button>
          </div>
        </div>

        {error ? (
          <p className="mt-3 rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-800 ring-1 ring-red-200">
            {error}
          </p>
        ) : null}
        {pesan ? (
          <p className="mt-3 rounded-xl bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 ring-1 ring-emerald-200">
            {pesan}
          </p>
        ) : null}
        {batchLog ? (
          <pre className="mt-3 max-h-36 overflow-auto rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 ring-1 ring-slate-200">
            {batchLog}
          </pre>
        ) : null}

        <p className="tka-pub-kesiapan-hint mt-3">
          Siswa tanpa attempt di kuis LMS dilewati saat kirim kelas. Setelah mengubah soal/kunci
          di kuis, pratinjau ulang lalu kirim ulang analisis.
        </p>
      </div>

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
        onTarik={() => void handleTarikAnalisis()}
      />
    </section>
  )
}
