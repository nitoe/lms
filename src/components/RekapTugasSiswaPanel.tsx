/**
 * Panel rekap lintas tugas di dashboard guru: pilih kelas → matriks siswa×tugas → PDF per siswa / kelas.
 * ANTIREGRESI §Tugas.RekapSiswa.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { TugasLms } from '../types/tugas'
import {
  bangunMatriksRekapKelas,
  bangunRekapSiswa,
  cetakRekapKelasPdf,
  cetakRekapSiswaPdf,
  ringkasDariSel,
  type MatriksRekapKelas,
  type OpsiRekapTugas,
  type StatusRekapTugas,
  type VersiCetakRekap,
} from '../lib/rekapTugasSiswa'

type Props = {
  /** Daftar tugas guru yang sudah dimuat di dashboard. */
  list: TugasLms[]
  namaGuru?: string
  /** Kelas yang tersedia dari cakupan / data tugas. */
  opsiKelas: string[]
}

const STATUS_WARNA: Partial<Record<StatusRekapTugas, string>> = {
  dinilai: 'tg-rekap-st--ok',
  perbaikan: 'tg-rekap-st--warn',
  terkumpul_belum_nilai: 'tg-rekap-st--info',
  penilaian_offline: 'tg-rekap-st--ungu',
  belum_kumpul: 'tg-rekap-st--abu',
  lewat_tanpa_kumpul: 'tg-rekap-st--bahaya',
  ditutup_tanpa_kumpul: 'tg-rekap-st--bahaya',
}

export default function RekapTugasSiswaPanel({ list, namaGuru, opsiKelas }: Props) {
  const kelasAwal = opsiKelas[0] || ''
  const [kelas, setKelas] = useState(kelasAwal)
  const [sertakanArsip, setSertakanArsip] = useState(false)
  const [mapel, setMapel] = useState('')
  const [matriks, setMatriks] = useState<MatriksRekapKelas | null>(null)
  const [busy, setBusy] = useState(false)
  const [galat, setGalat] = useState('')
  const [info, setInfo] = useState('')
  const [q, setQ] = useState('')
  /** lengkap = umpan balik + catatan; ringkas = hemat kertas */
  const [versiCetak, setVersiCetak] = useState<VersiCetakRekap>('lengkap')

  // Sinkron kelas bila opsi berubah
  useEffect(() => {
    if (!kelas && opsiKelas[0]) setKelas(opsiKelas[0])
    else if (kelas && opsiKelas.length && !opsiKelas.includes(kelas)) setKelas(opsiKelas[0] || '')
  }, [opsiKelas, kelas])

  const mapelOpsi = useMemo(() => {
    const set = new Set<string>()
    for (const t of list) {
      if (t.mapel) set.add(t.mapel)
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'id'))
  }, [list])

  const opsiMuat: OpsiRekapTugas = useMemo(
    () => ({
      sertakanArsip,
      mapel: mapel || undefined,
      namaGuru: namaGuru || '',
    }),
    [sertakanArsip, mapel, namaGuru],
  )

  const muat = useCallback(async () => {
    if (!kelas) {
      setGalat('Pilih kelas terlebih dahulu.')
      return
    }
    setBusy(true)
    setGalat('')
    setInfo('')
    setMatriks(null)
    try {
      const m = await bangunMatriksRekapKelas(list, kelas, opsiMuat)
      setMatriks(m)
      if (m.siswa.length === 0) {
        setInfo(`Tidak ada siswa aktif di kelas ${kelas}.`)
      } else if (m.tugas.length === 0) {
        setInfo(
          `Tidak ada tugas yang dihitung untuk kelas ${kelas}. Draf murni tidak ikut${sertakanArsip ? '' : '; arsip tidak disertakan'}.`,
        )
      } else {
        setInfo(`${m.siswa.length} siswa · ${m.tugas.length} tugas dihitung.`)
      }
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Gagal memuat rekap.')
    } finally {
      setBusy(false)
    }
  }, [kelas, list, opsiMuat, sertakanArsip])

  const siswaTampil = useMemo(() => {
    if (!matriks) return []
    const s = q.trim().toLowerCase()
    if (!s) return matriks.siswa
    return matriks.siswa.filter(
      (x) => x.nama.toLowerCase().includes(s) || x.id.toLowerCase().includes(s),
    )
  }, [matriks, q])

  function cetakSatu(siswaId: string, siswaNama: string) {
    if (!matriks) return
    const sel = matriks.selPerSiswa.get(siswaId) || []
    const siswa = matriks.siswa.find((x) => x.id === siswaId)
    if (!siswa) return
    const dok = bangunRekapSiswa({ siswa, sel, opsi: opsiMuat })
    const win = window.open('about:blank', '_blank')
    try {
      cetakRekapSiswaPdf(win, dok, versiCetak)
    } catch (e) {
      win?.close()
      setGalat(e instanceof Error ? e.message : `Gagal cetak PDF ${siswaNama}.`)
    }
  }

  function cetakSemua() {
    if (!matriks || matriks.siswa.length === 0) return
    const daftar = matriks.siswa.map((s) =>
      bangunRekapSiswa({
        siswa: s,
        sel: matriks.selPerSiswa.get(s.id) || [],
        opsi: opsiMuat,
      }),
    )
    const win = window.open('about:blank', '_blank')
    try {
      cetakRekapKelasPdf(win, daftar, matriks.kelas, versiCetak)
    } catch (e) {
      win?.close()
      setGalat(e instanceof Error ? e.message : 'Gagal cetak PDF kelas.')
    }
  }

  return (
    <section className="tg-rekap" aria-label="Rekap tugas per siswa">
      <div className="tg-rekap-kepala">
        <div>
          <h3 className="tg-rekap-judul">Rekap tugas per siswa</h3>
          <p className="tg-rekap-sub">
            Ringkasan semua tugas (bukan draf) di kelas pilihan: sudah dinilai, terkumpul, belum
            mengumpulkan, atau lewat tenggat. Ekspor PDF per siswa memuat legenda agar status tidak
            disalahartikan sebagai nilai gagal.
          </p>
        </div>
      </div>

      <div className="tg-rekap-alat">
        <label className="tg-rekap-label">
          Kelas
          <select
            value={kelas}
            onChange={(e) => {
              setKelas(e.target.value)
              setMatriks(null)
            }}
            disabled={busy || opsiKelas.length === 0}
          >
            {opsiKelas.length === 0 && <option value="">— tidak ada kelas —</option>}
            {opsiKelas.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label className="tg-rekap-label">
          Mapel
          <select
            value={mapel}
            onChange={(e) => {
              setMapel(e.target.value)
              setMatriks(null)
            }}
            disabled={busy}
          >
            <option value="">Semua mapel</option>
            {mapelOpsi.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="tg-rekap-cek">
          <input
            type="checkbox"
            checked={sertakanArsip}
            onChange={(e) => {
              setSertakanArsip(e.target.checked)
              setMatriks(null)
            }}
            disabled={busy}
          />
          Sertakan arsip
        </label>
        <fieldset className="tg-rekap-versi" disabled={busy}>
          <legend>Versi cetak PDF</legend>
          <label className="tg-rekap-cek">
            <input
              type="radio"
              name="versi-cetak-rekap"
              checked={versiCetak === 'lengkap'}
              onChange={() => setVersiCetak('lengkap')}
            />
            Lengkap
            <span className="tg-rekap-versi-hint">+ umpan balik</span>
          </label>
          <label className="tg-rekap-cek">
            <input
              type="radio"
              name="versi-cetak-rekap"
              checked={versiCetak === 'ringkas'}
              onChange={() => setVersiCetak('ringkas')}
            />
            Ringkas
            <span className="tg-rekap-versi-hint">hemat kertas</span>
          </label>
        </fieldset>
        <button type="button" className="tg-btn tg-btn--utama" disabled={busy || !kelas} onClick={() => void muat()}>
          {busy ? 'Memuat…' : matriks ? 'Muat ulang' : 'Muat rekap'}
        </button>
        {matriks && matriks.siswa.length > 0 && matriks.tugas.length > 0 && (
          <button
            type="button"
            className="tg-btn"
            disabled={busy}
            onClick={cetakSemua}
            title={
              versiCetak === 'ringkas'
                ? 'PDF kelas versi ringkas (tanpa umpan balik, hemat kertas)'
                : 'PDF kelas versi lengkap (dengan umpan balik & catatan)'
            }
          >
            Cetak PDF kelas ({versiCetak === 'ringkas' ? 'ringkas' : 'lengkap'})
          </button>
        )}
      </div>

      {galat && <p className="tg-pesan tg-pesan--error">{galat}</p>}
      {info && !galat && <p className="tg-pesan tg-pesan--info">{info}</p>}

      {matriks && matriks.siswa.length > 0 && (
        <>
          <div className="tg-rekap-cari">
            <input
              type="search"
              placeholder="Cari nama siswa…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Cari siswa di rekap"
            />
            <span className="tg-rekap-jum">{siswaTampil.length} siswa</span>
          </div>

          <div className="tg-rekap-tabel-bungkus">
            <table className="tg-rekap-tabel">
              <thead>
                <tr>
                  <th className="tg-rekap-th-nama">Siswa</th>
                  <th>Dinilai</th>
                  <th>Terkumpul*</th>
                  <th>Belum (waktu)</th>
                  <th>Lewat/tutup</th>
                  <th>Rata nilai</th>
                  <th>PDF</th>
                </tr>
              </thead>
              <tbody>
                {siswaTampil.map((s) => {
                  const sel = matriks.selPerSiswa.get(s.id) || []
                  const r = ringkasDariSel(sel.filter((x) => x.status !== 'tidak_dihitung'))
                  return (
                    <tr key={s.id}>
                      <td className="tg-rekap-nama">{s.nama}</td>
                      <td>
                        <span className={`tg-rekap-st ${STATUS_WARNA.dinilai || ''}`}>
                          {r.dinilai + r.perbaikan}
                        </span>
                      </td>
                      <td>
                        <span className={`tg-rekap-st ${STATUS_WARNA.terkumpul_belum_nilai || ''}`}>
                          {r.terkumpulBelumNilai}
                        </span>
                      </td>
                      <td>
                        <span className={`tg-rekap-st ${STATUS_WARNA.belum_kumpul || ''}`}>
                          {r.belumKumpul}
                        </span>
                      </td>
                      <td>
                        <span className={`tg-rekap-st ${STATUS_WARNA.lewat_tanpa_kumpul || ''}`}>
                          {r.lewatTanpaKumpul + r.ditutupTanpaKumpul}
                        </span>
                      </td>
                      <td>{r.rataNilai === null ? '—' : r.rataNilai}</td>
                      <td>
                        <button
                          type="button"
                          className="tg-btn tg-btn--kecil"
                          onClick={() => cetakSatu(s.id, s.nama)}
                          title={
                            versiCetak === 'ringkas'
                              ? `PDF ringkas — ${s.nama}`
                              : `PDF lengkap — ${s.nama}`
                          }
                        >
                          PDF
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="tg-rekap-footnote">
            *Terkumpul = bukti sudah masuk, belum ada nilai tersimpan. «Belum (waktu)» = tenggat masih
            terbuka — bukan nilai gagal. Pilih versi cetak di atas:{' '}
            <b>Lengkap</b> memuat umpan balik guru & catatan pengumpulan; <b>Ringkas</b> hanya status,
            nilai, dan predikat (hemat kertas).
          </p>
        </>
      )}
    </section>
  )
}
