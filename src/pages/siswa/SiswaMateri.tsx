import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useSiswa } from '../../context/SiswaContext'
import MateriHalamanViewer from '../../components/materi/MateriHalamanViewer'
import MateriHtmlViewer from '../../components/materi/MateriHtmlViewer'
import { daftarMateriKelas, pesanGagalMuatMateri } from '../../lib/materiSiswa'
import {
  jumlahHalaman,
  kelompokkanMateri,
  labelJenis,
} from '../../lib/materiUi'
import { aksenMapel, inisialMapel } from '../../lib/uiAksen'
import SiswaIcon from './SiswaIcon'
import { muatSampulRuangMap } from '../../lib/materi'
import '../../styles/siswa-materi.css'
import type { MateriLms } from '../../types/materi'

const PdfBaca = lazy(() => import('../../components/materi/PdfBaca'))

type Muat =
  | { status: 'loading' }
  | { status: 'error'; pesan: string }
  | { status: 'ok'; list: MateriLms[] }

type PerMapel = { mapel: string; items: MateriLms[] }

/**
 * Materi untuk siswa: pilih pelajaran (kartu bercover) → lihat materi per TP.
 * Materi jenis `halaman` dibuka inline dengan navigasi halaman.
 * Pilihan pelajaran disimpan di URL (`?mapel=`) agar tombol «kembali» HP berfungsi.
 */
export default function SiswaMateri() {
  const { sesi } = useSiswa()
  const kelas = sesi?.kelas ?? ''
  const [params, setParams] = useSearchParams()
  const [muat, setMuat] = useState<Muat>({ status: 'loading' })
  const [percobaan, setPercobaan] = useState(0)
  const [baca, setBaca] = useState<MateriLms | null>(null)

  const [sampul, setSampul] = useState<Record<string, string>>({})

  useEffect(() => {
    if (kelas) void muatSampulRuangMap([kelas]).then(setSampul)
  }, [kelas])

  useEffect(() => {
    if (!kelas) return
    let batal = false
    daftarMateriKelas(kelas)
      .then((list) => {
        if (!batal) setMuat({ status: 'ok', list })
      })
      .catch((e: unknown) => {
        if (!batal) setMuat({ status: 'error', pesan: pesanGagalMuatMateri(e) })
      })
    return () => {
      batal = true
    }
  }, [kelas, percobaan])

  const perMapel = useMemo<PerMapel[]>(() => {
    if (muat.status !== 'ok') return []
    const map = new Map<string, MateriLms[]>()
    for (const m of muat.list) {
      const arr = map.get(m.mapel) ?? []
      arr.push(m)
      map.set(m.mapel, arr)
    }
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b, 'id'))
      .map(([mapel, items]) => ({ mapel, items }))
  }, [muat])

  function cobaLagi() {
    setMuat({ status: 'loading' })
    setPercobaan((n) => n + 1)
  }

  const gambar = (mapel: string) => sampul[`${kelas.toUpperCase()}__${mapel}`]
  const latar = (mapel: string, url = gambar(mapel)) =>
    url ? `center / cover no-repeat url("${url}")` : aksenMapel(mapel).cover

  if (baca) {
    if (baca.jenis === 'pdf' && baca.url) {
      return (
        <Suspense fallback={<div className="lms-empty">Memuat materi…</div>}>
          <PdfBaca url={baca.url} judul={baca.judul} onTutup={() => setBaca(null)} />
        </Suspense>
      )
    }
    if (baca.jenis === 'html') {
      return (
        <MateriHtmlViewer
          materi={baca}
          mode="siswa"
          onTutup={() => setBaca(null)}
        />
      )
    }
    return (
      <MateriHalamanViewer
        materi={baca}
        mode="siswa"
        onTutup={() => setBaca(null)}
      />
    )
  }

  if (muat.status === 'loading') {
    return <div className="lms-empty">Memuat materi…</div>
  }

  if (muat.status === 'error') {
    return (
      <div className="lms-empty space-y-3">
        <p className="font-medium text-slate-700">{muat.pesan}</p>
        <button type="button" className="sw-btn-primary" onClick={cobaLagi}>
          Coba lagi
        </button>
      </div>
    )
  }

  if (perMapel.length === 0) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Belum ada materi untuk Kelas {kelas}</p>
        <p className="mt-1">Materi dari gurumu akan muncul di sini.</p>
      </div>
    )
  }

  const mapelAktif = params.get('mapel')
  const terpilih = mapelAktif ? perMapel.find((p) => p.mapel === mapelAktif) : undefined

  /* —— Detail satu pelajaran —— */
  if (terpilih) {
    const a = aksenMapel(terpilih.mapel)
    const kelompok = kelompokkanMateri(terpilih.items)
    return (
      <div className="space-y-5">
        <section className="kelas-hero" style={{ background: gambar(terpilih.mapel) ? `linear-gradient(#0006,#0008), ${latar(terpilih.mapel)}` : a.cover }}>
          <div className="kelas-hero-deco" aria-hidden />
          <div className="kelas-hero-inner">
            <button
              type="button"
              className="kelas-hero-back min-h-10 cursor-pointer items-center border-0 bg-transparent p-0"
              onClick={() => setParams({})}
            >
              ← Semua pelajaran
            </button>
            <div className="mt-3 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <span className="kelas-hero-badge">Kelas {kelas}</span>
                <h1 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
                  {terpilih.mapel}
                </h1>
                <p className="mt-1 text-xs text-white/85">{terpilih.items.length} materi</p>
              </div>
              <div className="kelas-hero-mark" style={{ color: a.coverFg }} aria-hidden>
                {inisialMapel(terpilih.mapel)}
              </div>
            </div>
          </div>
        </section>

        {kelompok.map((g) => (
          <section key={g.key} className="materi-group">
            <h2 className="sw-tp" title={g.label}>{g.label}</h2>
            <ul className="sw-kartu-grid">
              {g.items.map((m) => {
                const isi = (
                  <>
                    <div className="sw-kartu-sampul" style={{ background: latar(m.mapel, m.sampulKartuUrl || gambar(m.mapel)) }} />
                    <div className="sw-kartu-isi">
                      <strong>{m.judul}</strong>
                      <small>
                        {labelJenis(m.jenis)}
                        {m.jenis === 'halaman' && ` · ${jumlahHalaman(m)} halaman`}
                      </small>
                    </div>
                  </>
                )
                const diDalam =
                  m.jenis === 'halaman' || (m.jenis === 'html' && m.kontenHtml) || (m.jenis === 'pdf' && m.url)
                return (
                  <li key={m.id}>
                    {diDalam || !m.url ? (
                      <button type="button" className="sw-kartu" onClick={() => diDalam && setBaca(m)}>{isi}</button>
                    ) : (
                      <a className="sw-kartu" href={m.url} target="_blank" rel="noreferrer">{isi}</a>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>
        ))}
      </div>
    )
  }

  /* —— Daftar pelajaran —— */
  return (
    <div className="space-y-5">
      <div className="sw-page-head sw-tone-sky">
        <span className="sw-page-ico" aria-hidden>
          <SiswaIcon name="book" size={26} />
        </span>
        <div className="min-w-0">
          <h1 className="sw-page-title">Materi Pelajaran</h1>
          <p className="sw-page-sub">Pilih pelajaran yang mau kamu buka</p>
        </div>
        <span className="lms-count-pill">{perMapel.length} pelajaran</span>
      </div>
      <div className="sw-mapel-grid">
        {perMapel.map((p) => {
          const a = aksenMapel(p.mapel)
          return (
            <button
              key={p.mapel}
              type="button"
              className="lms-card sw-mapel-card"
              onClick={() => setParams({ mapel: p.mapel })}
            >
              <div className="lms-card-cover" style={{ background: latar(p.mapel) }}>
                <div className="lms-card-cover-deco" aria-hidden />
                {!gambar(p.mapel) && (
                  <div className="lms-card-cover-mark" style={{ color: a.coverFg }} aria-hidden>
                    {inisialMapel(p.mapel)}
                  </div>
                )}
              </div>
              <div className="lms-card-body">
                <h2 className="lms-card-title">{p.mapel}</h2>
                <div className="lms-card-footer">
                  <span className={`lms-chip ${a.chip}`}>{p.items.length} materi</span>
                </div>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
