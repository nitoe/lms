import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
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

/** Saringan terikat ke satu mapel; pindah mapel = saringan kosong lagi. */
type Saring = { mapel: string; q: string; tp: string; jenis: string }

const rapikan = (s: string) => s.toLocaleLowerCase('id').replace(/\s+/g, ' ').trim()

/** Semua kata harus ada di judul, deskripsi, bab, TP, mapel, atau judul halaman. */
function cocokCari(m: MateriLms, q: string): boolean {
  const kata = rapikan(q).split(' ').filter(Boolean)
  if (kata.length === 0) return true
  const teks = rapikan(
    [
      m.judul,
      m.deskripsi,
      m.bab,
      m.mapel,
      m.tpNomor ? `tp ${m.tpNomor}` : '',
      m.tpNama,
      ...(Array.isArray(m.halaman) ? m.halaman.map((h) => h.judul) : []),
    ]
      .filter(Boolean)
      .join(' '),
  )
  return kata.every((k) => teks.includes(k))
}

const namaJenis = (jenis: string) => (jenis === 'halaman' ? 'Bacaan' : labelJenis(jenis))

/**
 * Materi untuk siswa: pilih pelajaran (kartu bercover) → lihat materi per TP,
 * dengan pencarian dan saringan TP/jenis (ANTIREGRESI §Materi.Siswa.Cari).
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
  const [saring, setSaring] = useState<Saring>({ mapel: '', q: '', tp: '', jenis: '' })
  const posisiGulir = useRef(0)

  // Selesai membaca → kembali ke posisi daftar semula.
  useLayoutEffect(() => {
    if (!baca) window.scrollTo(0, posisiGulir.current)
  }, [baca])

  function buka(m: MateriLms) {
    posisiGulir.current = window.scrollY
    setBaca(m)
    window.scrollTo(0, 0)
  }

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
  const kunci = terpilih?.mapel ?? ''
  const aktif: Saring = saring.mapel === kunci ? saring : { mapel: kunci, q: '', tp: '', jenis: '' }
  const ubah = (ganti: Partial<Saring>) => setSaring({ ...aktif, ...ganti })

  /** Satu baris materi: sampul kecil di kiri, judul utuh di kanan. */
  function baris(m: MateriLms, tampilMapel = false) {
    const diDalam =
      m.jenis === 'halaman' || (m.jenis === 'html' && m.kontenHtml) || (m.jenis === 'pdf' && m.url)
    const keterangan =
      m.jenis === 'halaman' ? `Bacaan, ${jumlahHalaman(m)} halaman` : labelJenis(m.jenis)
    const isi = (
      <>
        <span
          className="sm-gambar"
          style={{ background: latar(m.mapel, m.sampulKartuUrl || gambar(m.mapel)) }}
          aria-hidden
        />
        <span className="sm-teks">
          <strong>{m.judul}</strong>
          <small>{tampilMapel ? `${m.mapel}${m.tpNomor ? `, TP ${m.tpNomor}` : ''}` : keterangan}</small>
        </span>
        <span className="sm-panah" aria-hidden>›</span>
      </>
    )
    return (
      <li key={m.id}>
        {diDalam || !m.url ? (
          <button type="button" className="sm-baris" onClick={() => diDalam && buka(m)}>{isi}</button>
        ) : (
          <a className="sm-baris" href={m.url} target="_blank" rel="noreferrer">{isi}</a>
        )}
      </li>
    )
  }

  const kotakCari = (label: string) => (
    <div className="sm-cari">
      <input
        type="search"
        enterKeyHint="search"
        value={aktif.q}
        onChange={(e) => ubah({ q: e.target.value })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        placeholder={label}
        aria-label={label}
      />
      {aktif.q && (
        <button type="button" onClick={() => ubah({ q: '' })} aria-label="Hapus pencarian">×</button>
      )}
    </div>
  )

  const kosong = (
    <div className="lms-empty">
      <p className="font-medium text-slate-700">Materi tidak ditemukan</p>
      <p className="mt-1">Coba kata lain yang lebih pendek.</p>
      <button type="button" className="sw-btn-primary mt-3" onClick={() => ubah({ q: '', tp: '', jenis: '' })}>
        Tampilkan semua materi
      </button>
    </div>
  )

  /* —— Detail satu pelajaran —— */
  if (terpilih) {
    const a = aksenMapel(terpilih.mapel)
    const semua = kelompokkanMateri(terpilih.items)
    const daftarJenis = [...new Set(terpilih.items.map((m) => m.jenis))]
    const tampil = semua
      .filter((g) => !aktif.tp || g.key === aktif.tp)
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (m) => (!aktif.jenis || m.jenis === aktif.jenis) && cocokCari(m, aktif.q),
        ),
      }))
      .filter((g) => g.items.length > 0)
    const jumlah = tampil.reduce((n, g) => n + g.items.length, 0)
    const menyaring = Boolean(aktif.q || aktif.tp || aktif.jenis)

    return (
      <div className="sm-halaman">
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
            <h1 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{terpilih.mapel}</h1>
            <p className="mt-1 text-xs text-white/85">Kelas {kelas}, {terpilih.items.length} materi</p>
          </div>
        </section>

        <div className="sm-alat">
          <div className="sm-alat-atas">
            {kotakCari('Cari materi…')}
            {daftarJenis.length > 1 && (
              <select
                className="sm-jenis"
                value={aktif.jenis}
                onChange={(e) => ubah({ jenis: e.target.value })}
                aria-label="Saring jenis materi"
              >
                <option value="">Semua jenis</option>
                {daftarJenis.map((j) => (
                  <option key={j} value={j}>{namaJenis(j)}</option>
                ))}
              </select>
            )}
          </div>
          {semua.length > 1 && (
            <div className="sm-chips" role="group" aria-label="Pilih tujuan pembelajaran">
              {[{ key: '', nama: 'Semua TP' }, ...semua.map((g) => ({
                key: g.key,
                nama: g.key.startsWith('tp:') && g.items[0].tpNomor ? `TP ${g.items[0].tpNomor}` : g.label,
              }))].map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className="sm-chip"
                  aria-pressed={aktif.tp === c.key}
                  onClick={() => {
                    ubah({ tp: c.key })
                    window.scrollTo({ top: 0 })
                  }}
                >
                  {c.nama}
                </button>
              ))}
            </div>
          )}
        </div>

        {menyaring && jumlah > 0 && (
          <p className="sm-hasil" role="status">{jumlah} materi ditemukan</p>
        )}

        {tampil.map((g) => {
          const nomor = g.key.startsWith('tp:') ? g.items[0].tpNomor : undefined
          const judulTp = nomor ? (g.items[0].tpNama ?? g.label) : g.label
          return (
            <section key={g.key} className="sm-tp" aria-label={g.label}>
              <header className="sm-tp-kepala">
                <div className="sm-tp-baris">
                  <h2>{nomor ? `TP ${nomor}` : g.key.startsWith('tp:') ? 'Tujuan pembelajaran' : judulTp}</h2>
                  <span>{g.items.length} materi</span>
                </div>
                {g.key.startsWith('tp:') &&
                  (judulTp.length > 90 ? (
                    <details>
                      <summary><span>{judulTp}</span></summary>
                    </details>
                  ) : (
                    <p>{judulTp}</p>
                  ))}
              </header>
              <ul className="sm-daftar">{g.items.map((m) => baris(m))}</ul>
            </section>
          )
        })}

        {jumlah === 0 && kosong}
      </div>
    )
  }

  /* —— Daftar pelajaran —— */
  const hasil = aktif.q.trim()
    ? perMapel.flatMap((p) => p.items.filter((m) => cocokCari(m, aktif.q)))
    : null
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
      {kotakCari('Cari materi di semua pelajaran…')}
      {hasil && hasil.length === 0 && kosong}
      {hasil && hasil.length > 0 && (
        <section className="sm-tp">
          <header className="sm-tp-kepala">
            <div className="sm-tp-baris">
              <h2>Hasil pencarian</h2>
              <span role="status">{hasil.length} materi</span>
            </div>
          </header>
          <ul className="sm-daftar">{hasil.map((m) => baris(m, true))}</ul>
        </section>
      )}
      {!hasil && <div className="sw-mapel-grid">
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
      </div>}
    </div>
  )
}
