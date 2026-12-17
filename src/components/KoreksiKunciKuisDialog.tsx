/**
 * Dialog koreksi kunci pada snapshot soal kuis (tanpa mengubah bank).
 * Khusus PG: boleh beberapa opsi diterima (salah satu = skor penuh).
 * Setelah simpan, guru biasanya menekan «Hitung ulang nilai».
 */
import { useEffect, useMemo, useState } from 'react'
import type { KuisLms, SoalKuis } from '../types/kuis'
import { NAMA_TIPE } from '../types/soal'
import { daftarKunciPg, normalisasiSimpanKunciPg } from '../types/soal'
import { teksPolos } from '../lib/html'
import { updateKuis } from '../lib/kuis'

type Props = {
  kuis: KuisLms
  open: boolean
  onClose: () => void
  /** Dipanggil setelah snapshot tersimpan (agar parent muat ulang kuis). */
  onSaved: () => void
}

function ringkasTeks(html: string, n = 120): string {
  const t = teksPolos(html || '').trim()
  if (t.length <= n) return t || '(tanpa teks)'
  return t.slice(0, n) + '…'
}

export default function KoreksiKunciKuisDialog({ kuis, open, onClose, onSaved }: Props) {
  const awal = useMemo(() => JSON.parse(JSON.stringify(kuis.soal ?? [])) as SoalKuis[], [kuis.id, kuis.soal])
  const [soal, setSoal] = useState<SoalKuis[]>(awal)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  // sinkron saat dibuka ulang
  useEffect(() => {
    if (open) {
      setSoal(JSON.parse(JSON.stringify(kuis.soal ?? [])) as SoalKuis[])
      setError('')
      setInfo('')
    }
  }, [open, kuis.id, kuis.soal])

  if (!open) return null

  const objektif = soal
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => s.tipe === 'pg' || s.tipe === 'pgk' || s.tipe === 'isian' || s.tipe === 'bs')

  function setKunciPg(idx: number, opsiId: string) {
    setSoal((prev) => {
      const next = [...prev]
      const s = next[idx]
      if (!s || s.tipe !== 'pg') return prev
      const cur = daftarKunciPg(s.kunci)
      const k = cur.includes(opsiId) ? cur.filter((x) => x !== opsiId) : [...cur, opsiId]
      next[idx] = { ...s, tipe: 'pg', kunci: normalisasiSimpanKunciPg(k) }
      return next
    })
  }

  function setKunciPgk(idx: number, opsiId: string) {
    setSoal((prev) => {
      const next = [...prev]
      const s = next[idx]
      if (!s || s.tipe !== 'pgk') return prev
      const cur = Array.isArray(s.kunci) ? s.kunci : []
      const k = cur.includes(opsiId) ? cur.filter((x) => x !== opsiId) : [...cur, opsiId]
      next[idx] = { ...s, tipe: 'pgk', kunci: k }
      return next
    })
  }

  function setKunciIsian(idx: number, teks: string) {
    setSoal((prev) => {
      const next = [...prev]
      const s = next[idx]
      if (!s || s.tipe !== 'isian') return prev
      // satu baris dipisah ; untuk beberapa varian
      const kunci = teks
        .split(';')
        .map((x) => x.trim())
        .filter(Boolean)
      next[idx] = { ...s, tipe: 'isian', kunci: kunci.length ? kunci : [''] }
      return next
    })
  }

  function setBs(idx: number, pernyataanId: string, benar: boolean) {
    setSoal((prev) => {
      const next = [...prev]
      const s = next[idx]
      if (!s || s.tipe !== 'bs') return prev
      const pernyataan = (s.pernyataan || []).map((p) =>
        p.id === pernyataanId ? { ...p, benar } : p,
      )
      next[idx] = { ...s, tipe: 'bs', pernyataan }
      return next
    })
  }

  async function simpan() {
    setBusy(true)
    setError('')
    setInfo('')
    try {
      // Validasi ringan PG/PGK
      for (const s of soal) {
        if (s.tipe === 'pg') {
          if (daftarKunciPg(s.kunci).length < 1) {
            throw new Error(`Soal PG «${ringkasTeks(s.teks, 40)}» belum punya kunci.`)
          }
        }
        if (s.tipe === 'pgk') {
          if (!Array.isArray(s.kunci) || s.kunci.length < 1) {
            throw new Error(`Soal PGK «${ringkasTeks(s.teks, 40)}» belum punya kunci.`)
          }
        }
      }
      await updateKuis(kuis.id, { soal })
      setInfo('Kunci snapshot tersimpan. Lanjutkan dengan «Hitung ulang nilai» agar skor siswa mengikuti kunci baru.')
      onSaved()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan kunci.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-900/40 p-3 sm:items-center" role="dialog" aria-modal="true">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">Koreksi kunci (snapshot kuis)</h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Mengubah kunci di kuis ini saja (bank soal tidak berubah). Untuk PG: centang ≥1 opsi
              yang diterima — siswa tetap pilih satu; salah satu yang dicentang = skor penuh.
            </p>
          </div>
          <button type="button" className="lms-btn-secondary text-xs shrink-0" onClick={onClose} disabled={busy}>
            Tutup
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {error && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 ring-1 ring-red-200">{error}</p>
          )}
          {info && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900 ring-1 ring-emerald-200">{info}</p>
          )}

          {objektif.length === 0 && (
            <p className="text-sm text-slate-600">Tidak ada soal objektif (PG / PGK / isian / BS) pada kuis ini.</p>
          )}

          {objektif.map(({ s, idx }) => (
            <section key={s.id} className="rounded-xl border border-slate-200 bg-slate-50/60 p-3">
              <div className="mb-2 flex flex-wrap items-baseline gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  {NAMA_TIPE[s.tipe] || s.tipe}
                </span>
                <span className="text-sm font-medium text-slate-800">{ringkasTeks(s.teks)}</span>
              </div>

              {(s.tipe === 'pg' || s.tipe === 'pgk') && (
                <ul className="space-y-1.5">
                  {(s.opsi || []).map((o, oi) => {
                    const checked =
                      s.tipe === 'pg'
                        ? daftarKunciPg(s.kunci).includes(o.id)
                        : Array.isArray(s.kunci) && s.kunci.includes(o.id)
                    return (
                      <li key={o.id}>
                        <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-200 hover:bg-muh-50">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={checked}
                            onChange={() =>
                              s.tipe === 'pg' ? setKunciPg(idx, o.id) : setKunciPgk(idx, o.id)
                            }
                          />
                          <span className="text-sm text-slate-800">
                            <span className="font-semibold text-slate-500 mr-1">
                              {String.fromCharCode(65 + oi)}.
                            </span>
                            {teksPolos(o.teks) || (o.gambarId ? '(gambar)' : '(kosong)')}
                          </span>
                        </label>
                      </li>
                    )
                  })}
                  {s.tipe === 'pg' && (
                    <p className="text-[11px] text-slate-500 pt-1">
                      PG: centang semua opsi yang diterima. Ini bukan PG kompleks — siswa hanya memilih
                      satu jawaban.
                    </p>
                  )}
                </ul>
              )}

              {s.tipe === 'isian' && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Kunci isian (pisahkan varian dengan titik koma)
                  </label>
                  <input
                    type="text"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={(Array.isArray(s.kunci) ? s.kunci : []).join('; ')}
                    onChange={(e) => setKunciIsian(idx, e.target.value)}
                  />
                </div>
              )}

              {s.tipe === 'bs' && (
                <ul className="space-y-1.5">
                  {(s.pernyataan || []).map((p, pi) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white px-2 py-1.5 ring-1 ring-slate-200">
                      <span className="text-sm text-slate-800 flex-1 min-w-[8rem]">
                        {pi + 1}. {teksPolos(p.teks) || '(kosong)'}
                      </span>
                      <label className="text-xs flex items-center gap-1">
                        <input
                          type="radio"
                          name={`bs-${s.id}-${p.id}`}
                          checked={p.benar === true}
                          onChange={() => setBs(idx, p.id, true)}
                        />
                        Benar
                      </label>
                      <label className="text-xs flex items-center gap-1">
                        <input
                          type="radio"
                          name={`bs-${s.id}-${p.id}`}
                          checked={p.benar === false}
                          onChange={() => setBs(idx, p.id, false)}
                        />
                        Salah
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
          <button type="button" className="lms-btn-secondary text-sm" onClick={onClose} disabled={busy}>
            Batal
          </button>
          <button type="button" className="lms-btn-primary text-sm" onClick={() => void simpan()} disabled={busy}>
            {busy ? 'Menyimpan…' : 'Simpan kunci snapshot'}
          </button>
        </footer>
      </div>
    </div>
  )
}
