import { useEffect, useMemo, useState } from 'react'
import SoalTampil from './SoalTampil'
import StimulusSoal, { punyaStimulus } from './StimulusSoal'
import { nilaiJawaban } from '../../lib/penilaian'
import { adalahMapelTka } from '../../lib/tkaAkses'
import type { JawabanSoal, PaketSoal, Soal } from '../../types/soal'
import '../../styles/tka.css'

type StatusJawab = 'kosong' | 'sebagian' | 'lengkap'

/** Kosong / sebagian (tabel B/S) / lengkap — selaras SiswaTka. */
function statusJawab(soal: Soal, v: JawabanSoal | undefined): StatusJawab {
  if (v == null || v === '') return 'kosong'
  if (Array.isArray(v)) return v.length === 0 ? 'kosong' : 'lengkap'
  if (typeof v === 'object') {
    const n = Object.keys(v).length
    if (n === 0) return 'kosong'
    if (soal.tipe === 'bs' && Array.isArray(soal.pernyataan)) {
      return n < soal.pernyataan.length ? 'sebagian' : 'lengkap'
    }
    if (soal.tipe === 'jodoh' && Array.isArray(soal.pasangan)) {
      const terisi = Object.values(v as Record<string, string>).filter(Boolean).length
      return terisi < soal.pasangan.length ? 'sebagian' : 'lengkap'
    }
    return 'lengkap'
  }
  return 'lengkap'
}

/**
 * Pratinjau paket / kuis seperti dilihat siswa.
 * - Mapel biasa: daftar soal bertumpuk + «Periksa jawaban».
 * - Mapel TKA: layout pengerjaan TKA (satu soal, nav nomor, stimulus dua kolom,
 *   zoom, ragu-ragu, tinjau) agar guru melihat tampilan yang sama dengan murid.
 */
export default function PratinjauSoal({ paket, onTutup }: { paket: PaketSoal; onTutup: () => void }) {
  const modeTka = adalahMapelTka(paket.mapel)
  const [jawaban, setJawaban] = useState<Record<string, JawabanSoal>>({})
  const [diperiksa, setDiperiksa] = useState(false)
  const seed = useMemo(() => Math.random().toString(36).slice(2), [])

  // Mode TKA
  const [idx, setIdx] = useState(0)
  const [ragu, setRagu] = useState<string[]>([])
  const [zoom, setZoom] = useState(1)
  const [tinjau, setTinjau] = useState(false)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (tinjau) {
          setTinjau(false)
          return
        }
        onTutup()
        return
      }
      if (!modeTka || tinjau) return
      const t = e.target as HTMLElement | null
      if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(i + 1, Math.max(0, paket.soal.length - 1)))
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1))
    }
    window.addEventListener('keydown', onKey)
    const lama = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = lama
    }
  }, [onTutup, modeTka, tinjau, paket.soal.length])

  const soalTampil = useMemo(() => {
    if (!paket.acakSoal) return paket.soal
    return [...paket.soal].sort((a, b) => (a.id + seed).localeCompare(b.id + seed))
  }, [paket.soal, paket.acakSoal, seed])

  useEffect(() => {
    if (idx >= soalTampil.length) setIdx(Math.max(0, soalTampil.length - 1))
  }, [soalTampil.length, idx])

  const hasil = useMemo(
    () => (diperiksa ? soalTampil.map((s) => nilaiJawaban(s, jawaban[s.id])) : []),
    [diperiksa, soalTampil, jawaban],
  )
  const skor = hasil.reduce((t, h) => t + h.skor, 0)
  const maks = soalTampil.reduce((t, s) => t + s.poin, 0)
  const adaManual = hasil.some((h) => h.status === 'manual')

  const status = useMemo(
    () => soalTampil.map((s) => statusJawab(s, jawaban[s.id])),
    [soalTampil, jawaban],
  )
  const nLengkap = status.filter((s) => s === 'lengkap').length
  const nKosong = status.filter((s) => s === 'kosong').length
  const nSebagian = status.length - nLengkap - nKosong

  function ulangi() {
    setJawaban({})
    setDiperiksa(false)
    setIdx(0)
    setRagu([])
    setTinjau(false)
  }

  function toggleRagu(id: string) {
    setRagu((r) => (r.includes(id) ? r.filter((x) => x !== id) : [...r, id]))
  }

  function setZoomClamp(z: number) {
    setZoom(Math.min(1.5, Math.max(0.9, Math.round(z * 100) / 100)))
  }

  /* ── Mode TKA: layout pengerjaan seperti SiswaTka ── */
  if (modeTka) {
    const soal = soalTampil[idx]
    const persen = soalTampil.length ? Math.round((nLengkap / soalTampil.length) * 100) : 0
    const pisah = soal ? punyaStimulus(soal) : false

    return (
      <div className="soal-modal" role="dialog" aria-modal="true" aria-label="Pratinjau TKA tampilan siswa">
        <div className="soal-modal-kotak soal-modal-kotak--lebar soal-modal-kotak--tka">
          <header className="soal-modal-kepala">
            <div className="min-w-0">
              <p className="soal-modal-sub">Pratinjau tampilan TKA siswa</p>
              <h2 className="truncate text-base font-bold text-slate-900">{paket.judul || 'Kuis TKA'}</h2>
            </div>
            <button type="button" className="lms-btn-secondary" onClick={onTutup}>
              Tutup
            </button>
          </header>

          <div className="soal-modal-badan soal-modal-badan--pratinjau-tka">
            {soalTampil.length === 0 && <div className="lms-empty">Belum ada soal.</div>}
            {soal && (
              <div
                className="sw-kuis-kerja tka-kerja tka-kerja--pratinjau"
                style={{ ['--tka-zoom' as string]: String(zoom) }}
              >
                <header className="sw-kuis-kerja-head tka-kepala">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-slate-800">{paket.judul}</div>
                    <div className="text-xs text-slate-500">
                      Soal {idx + 1} dari {soalTampil.length}
                      <span className="ml-2 font-medium text-slate-400">· Pratinjau (tidak tersimpan)</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="tka-zoom" role="group" aria-label="Ukuran huruf">
                      <button
                        type="button"
                        onClick={() => setZoomClamp(zoom - 0.1)}
                        disabled={zoom <= 0.9}
                        aria-label="Perkecil huruf"
                      >
                        A−
                      </button>
                      <button
                        type="button"
                        onClick={() => setZoomClamp(zoom + 0.1)}
                        disabled={zoom >= 1.5}
                        aria-label="Perbesar huruf"
                      >
                        A+
                      </button>
                    </div>
                    <div className="tka-timer" title="Timer hanya contoh di pratinjau">
                      --:--
                    </div>
                  </div>
                  <div
                    className="tka-progres"
                    role="progressbar"
                    aria-valuenow={persen}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Soal terjawab"
                  >
                    <div className="tka-progres-isi" style={{ width: `${persen}%` }} />
                  </div>
                </header>

                <div className="tka-badan">
                  <aside className="sw-kuis-nav tka-nav" aria-label="Navigasi soal">
                    <div className="mb-2 text-xs font-semibold text-slate-500">
                      {nLengkap}/{soalTampil.length} terjawab
                    </div>
                    <div className="sw-kuis-nav-grid">
                      {soalTampil.map((s, i) => {
                        const st = status[i]
                        const kls = [
                          'sw-kuis-nav-btn',
                          i === idx ? 'sw-kuis-nav-btn--aktif' : st === 'lengkap' ? 'sw-kuis-nav-btn--jawab' : '',
                          st === 'sebagian' && i !== idx ? 'tka-nav--sebagian' : '',
                          ragu.includes(s.id) ? 'tka-nav--ragu' : '',
                        ]
                          .filter(Boolean)
                          .join(' ')
                        return (
                          <button
                            key={s.id}
                            type="button"
                            className={kls}
                            onClick={() => setIdx(i)}
                            aria-label={`Soal ${i + 1}${ragu.includes(s.id) ? ', ragu-ragu' : ''}`}
                          >
                            {i + 1}
                          </button>
                        )
                      })}
                    </div>
                    <div className="sw-kuis-nav-legend">
                      <span>
                        <i className="sw-kuis-dot sw-kuis-dot--aktif" /> Sekarang
                      </span>
                      <span>
                        <i className="sw-kuis-dot sw-kuis-dot--jawab" /> Terjawab
                      </span>
                      <span>
                        <i className="sw-kuis-dot tka-dot--sebagian" /> Sebagian
                      </span>
                      <span>
                        <i className="sw-kuis-dot tka-dot--ragu" /> Ragu-ragu
                      </span>
                    </div>
                  </aside>

                  <div className={`tka-isi ${pisah ? 'tka-isi--dua' : ''}`}>
                    {pisah && <StimulusSoal soal={soal} className="tka-stimulus" />}
                    <div className="tka-soal min-w-0">
                      <SoalTampil
                        soal={soal}
                        nomor={idx + 1}
                        jawaban={jawaban[soal.id]}
                        onJawab={(j) => setJawaban((prev) => ({ ...prev, [soal.id]: j }))}
                        seed={seed}
                        tanpaStimulus={pisah}
                        diperiksa={diperiksa}
                        hasil={diperiksa ? hasil[idx] : undefined}
                      />
                    </div>
                  </div>
                </div>

                <footer className="sw-kuis-kerja-foot tka-kaki">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => setIdx((i) => i - 1)}
                    className="lms-btn-secondary text-sm"
                  >
                    ← Sebelumnya
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleRagu(soal.id)}
                    className={`tka-ragu ${ragu.includes(soal.id) ? 'tka-ragu--aktif' : ''}`}
                    aria-pressed={ragu.includes(soal.id)}
                  >
                    {ragu.includes(soal.id) ? 'Ragu-ragu ✓' : 'Ragu-ragu'}
                  </button>
                  {idx < soalTampil.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setIdx((i) => i + 1)}
                      className="lms-btn-primary text-sm"
                    >
                      Selanjutnya →
                    </button>
                  ) : (
                    <button type="button" onClick={() => setTinjau(true)} className="lms-btn-primary text-sm">
                      Tinjau &amp; periksa
                    </button>
                  )}
                </footer>
              </div>
            )}
          </div>

          <footer className="soal-modal-kaki">
            {diperiksa ? (
              <>
                <p className="text-sm font-semibold text-slate-800">
                  Skor uji: {Math.round(skor * 100) / 100} / {maks}
                  {adaManual && <span className="font-normal text-muted"> (uraian dinilai guru)</span>}
                </p>
                <button type="button" className="lms-btn-secondary" onClick={ulangi}>
                  Coba lagi
                </button>
              </>
            ) : (
              <>
                <p className="text-xs text-muted">
                  Pratinjau layout TKA siswa — jawaban tidak disimpan. ←/→ pindah soal.
                </p>
                <button type="button" className="lms-btn-primary" onClick={() => setDiperiksa(true)}>
                  Periksa jawaban
                </button>
              </>
            )}
          </footer>

          {tinjau && (
            <div className="tka-overlay" role="dialog" aria-modal="true" aria-label="Tinjau jawaban">
              <div className="tka-dialog">
                <h2 className="tka-dialog-judul">Tinjau jawaban</h2>
                <p className="tka-dialog-isi">
                  {nLengkap}/{soalTampil.length} terjawab
                  {nSebagian > 0 ? ` · ${nSebagian} sebagian` : ''}
                  {nKosong > 0 ? ` · ${nKosong} belum diisi` : ''}
                  {ragu.length > 0 ? ` · ${ragu.length} ditandai ragu` : ''}
                </p>
                {(nKosong > 0 || nSebagian > 0 || ragu.length > 0) && (
                  <div className="tka-perhatian">
                    <p className="text-xs font-semibold text-slate-600 mb-2">Perlu perhatian</p>
                    <div className="tka-perhatian-grid">
                      {soalTampil.map((s, i) =>
                        status[i] !== 'lengkap' || ragu.includes(s.id) ? (
                          <button
                            key={s.id}
                            type="button"
                            className={`sw-kuis-nav-btn ${status[i] === 'kosong' ? '' : status[i] === 'sebagian' ? 'tka-nav--sebagian' : 'sw-kuis-nav-btn--jawab'} ${ragu.includes(s.id) ? 'tka-nav--ragu' : ''}`}
                            onClick={() => {
                              setIdx(i)
                              setTinjau(false)
                            }}
                          >
                            {i + 1}
                          </button>
                        ) : null,
                      )}
                    </div>
                  </div>
                )}
                {nKosong === 0 && nSebagian === 0 && ragu.length === 0 && (
                  <p className="text-sm text-emerald-700">Semua soal sudah terjawab.</p>
                )}
                <div className="tka-dialog-aksi">
                  <button type="button" className="lms-btn-secondary text-sm" onClick={() => setTinjau(false)}>
                    Kembali mengerjakan
                  </button>
                  <button
                    type="button"
                    className="lms-btn-primary text-sm"
                    onClick={() => {
                      setTinjau(false)
                      setDiperiksa(true)
                    }}
                  >
                    Periksa jawaban
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  /* ── Mode biasa: daftar bertumpuk ── */
  return (
    <div className="soal-modal" role="dialog" aria-modal="true" aria-label="Pratinjau paket soal">
      <div className="soal-modal-kotak">
        <header className="soal-modal-kepala">
          <div className="min-w-0">
            <p className="soal-modal-sub">Pratinjau tampilan siswa</p>
            <h2 className="truncate text-base font-bold text-slate-900">{paket.judul || 'Paket soal'}</h2>
          </div>
          <button type="button" className="lms-btn-secondary" onClick={onTutup}>
            Tutup
          </button>
        </header>

        <div className="soal-modal-badan soal-modal-badan--pratinjau">
          {soalTampil.length === 0 && <div className="lms-empty">Belum ada soal.</div>}
          {soalTampil.map((s, i) => (
            <SoalTampil
              key={s.id}
              soal={s}
              nomor={i + 1}
              seed={seed}
              jawaban={jawaban[s.id]}
              onJawab={(j) => setJawaban((p) => ({ ...p, [s.id]: j }))}
              diperiksa={diperiksa}
              hasil={hasil[i]}
            />
          ))}
        </div>

        <footer className="soal-modal-kaki">
          {diperiksa ? (
            <>
              <p className="text-sm font-semibold text-slate-800">
                Skor uji: {Math.round(skor * 100) / 100} / {maks}
                {adaManual && <span className="font-normal text-muted"> (uraian dinilai guru)</span>}
              </p>
              <button type="button" className="lms-btn-secondary" onClick={ulangi}>
                Coba lagi
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-muted">Ini hanya uji coba — jawaban tidak disimpan.</p>
              <button type="button" className="lms-btn-primary" onClick={() => setDiperiksa(true)}>
                Periksa jawaban
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  )
}
