/**
 * Panel admin: migrasi isi tahunAjaran + semester pada kuis/tugas yang belum berlabel.
 * Hanya mengisi field kosong — tidak menimpa. Dry-run tersedia.
 */
import { useState } from 'react'
import {
  migrasiPeriodeSemua,
  ambilPeriodeAktif,
  type HasilMigrasiPeriode,
} from '../lib/periodeAkademik'

export function MigrasiPeriodePanel() {
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<string>('')
  const [hasil, setHasil] = useState<{
    kuis: HasilMigrasiPeriode
    tugas: HasilMigrasiPeriode
  } | null>(null)

  async function jalankan(dryRun: boolean) {
    setBusy(true)
    setLog('')
    setHasil(null)
    try {
      const aktif = await ambilPeriodeAktif()
      setLog(
        `Periode aktif: ${aktif.label} (sumber: ${aktif.sumber}). ` +
          (dryRun ? 'Mode pratinjau (dry-run)…' : 'Menulis ke Firestore…'),
      )
      const r = await migrasiPeriodeSemua({ dryRun })
      setHasil(r)
      setLog(
        (dryRun ? 'Pratinjau selesai. ' : 'Migrasi selesai. ') +
          `Kuis: ${r.kuis.diisi} diisi / ${r.kuis.dilewati} dilewati / ${r.kuis.diproses} diproses. ` +
          `Tugas: ${r.tugas.diisi} diisi / ${r.tugas.dilewati} dilewati / ${r.tugas.diproses} diproses.`,
      )
    } catch (e) {
      setLog(`Gagal: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 text-sm">
      <h3 className="font-semibold text-amber-950">Migrasi periode akademik</h3>
      <p className="mt-1 text-amber-900/80">
        Mengisi <code className="text-xs">tahunAjaran</code> + <code className="text-xs">semester</code>{' '}
        hanya pada kuis/tugas yang belum punya keduanya. Inferensi dari waktu mulai / tenggat / tanggal
        dibuat; bila tidak ada → periode aktif sekolah. Data yang sudah tersinkron ke Penilaian tidak
        diubah di sisi rapor.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => jalankan(true)}
          className="rounded-lg bg-white px-3 py-1.5 font-medium text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100 disabled:opacity-50"
        >
          Pratinjau (dry-run)
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                'Isi field periode pada dokumen yang belum berlabel? Hanya field kosong yang diubah.',
              )
            ) {
              jalankan(false)
            }
          }}
          className="rounded-lg bg-amber-700 px-3 py-1.5 font-medium text-white hover:bg-amber-800 disabled:opacity-50"
        >
          Jalankan migrasi
        </button>
      </div>
      {log && <p className="mt-3 text-amber-950">{log}</p>}
      {hasil && (
        <ul className="mt-2 list-inside list-disc text-xs text-amber-900/90">
          {(hasil.kuis.error.length > 0 || hasil.tugas.error.length > 0) && (
            <li className="text-red-700">
              Error: {[...hasil.kuis.error, ...hasil.tugas.error].slice(0, 5).join(' · ')}
            </li>
          )}
        </ul>
      )}
    </div>
  )
}
