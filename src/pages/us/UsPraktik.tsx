import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import {
  KELAS_US,
  LABEL_MAPEL_US,
  MAPEL_US,
  bolehAksesUsStaf,
} from '../../lib/ujianSekolahAkses'
import { buatTugas, daftarTugas } from '../../lib/tugas'
import type { TugasLms } from '../../types/tugas'
import { LABEL_STATUS_TUGAS, normalisasiStatusTugas } from '../../types/tugas'
import '../../styles/us.css'

/**
 * Kelola ujian praktik/proyek US di dalam menu Ujian Sekolah (tidak bercampur katalog Tugas biasa).
 * Data tetap lms_tugas dengan mapel prefix US — ANTIREGRESI §Us.Isolasi.
 */

type FormState = {
  kelas: string
  mapel: string
  judul: string
  deskripsi: string
  jenis: 'mapel' | 'proyek'
}

const FORM_KOSONG: FormState = {
  kelas: '6A',
  mapel: MAPEL_US[0] ?? 'US Matematika',
  judul: '',
  deskripsi: '',
  jenis: 'mapel',
}

export default function UsPraktik() {
  const { user, profil } = useAuth()
  const boleh = bolehAksesUsStaf(user, profil)

  const [list, setList] = useState<TugasLms[] | null>(null)
  const [galat, setGalat] = useState('')
  const [info, setInfo] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState<FormState>(FORM_KOSONG)
  const [tampilForm, setTampilForm] = useState(false)
  const [filterKelas, setFilterKelas] = useState<'semua' | string>('semua')
  const [filterMapel, setFilterMapel] = useState<'semua' | string>('semua')

  const muat = useCallback(async () => {
    setGalat('')
    try {
      const semua: TugasLms[] = []
      const seen = new Set<string>()
      await Promise.all(
        KELAS_US.flatMap((kelas) =>
          MAPEL_US.map(async (mapel) => {
            try {
              const rows = await daftarTugas(kelas, mapel)
              for (const t of rows) {
                if (!seen.has(t.id)) {
                  seen.add(t.id)
                  semua.push(t)
                }
              }
            } catch (e) {
              console.warn('UsPraktik daftarTugas', kelas, mapel, e)
            }
          }),
        ),
      )
      semua.sort((a, b) => String(a.judul).localeCompare(String(b.judul), 'id'))
      setList(semua)
    } catch (e: unknown) {
      setGalat(e instanceof Error ? e.message : 'Gagal memuat tugas praktik US')
      setList([])
    }
  }, [])

  useEffect(() => {
    if (boleh) void muat()
  }, [boleh, muat])

  const terfilter = useMemo(() => {
    if (!list) return []
    return list.filter((t) => {
      if (filterKelas !== 'semua' && String(t.kelas).toUpperCase() !== filterKelas) return false
      if (filterMapel !== 'semua' && t.mapel !== filterMapel) return false
      return !t.arsip
    })
  }, [list, filterKelas, filterMapel])

  async function simpanBaru(e: FormEvent) {
    e.preventDefault()
    if (!form.judul.trim()) {
      setGalat('Judul wajib diisi.')
      return
    }
    if (!MAPEL_US.includes(form.mapel as (typeof MAPEL_US)[number])) {
      setGalat('Mapel harus mapel Ujian Sekolah (prefix US).')
      return
    }
    if (!(KELAS_US as readonly string[]).includes(form.kelas.toUpperCase())) {
      setGalat('Kelas harus 6A atau 6B.')
      return
    }
    setBusy(true)
    setGalat('')
    setInfo('')
    try {
      const id = await buatTugas({
        kelas: form.kelas.toUpperCase(),
        mapel: form.mapel,
        judul: form.judul.trim(),
        deskripsi: form.deskripsi.trim() || undefined,
        jenis: form.jenis,
        jenisPenilaian: 'sas',
        statusTugas: 'draf',
        aktif: false,
        namaGuru: profil?.nama || '',
      })
      setInfo(`Tugas draf tersimpan. Lanjutkan atur instruksi, bukti, dan nilai di detail.`)
      setForm(FORM_KOSONG)
      setTampilForm(false)
      await muat()
      // Detail lengkap (rubrik, bukti, status) tetap memakai TugasDetail — data US, entry dari sini.
      window.location.assign(`/tugas/${id}?dari=ujian-sekolah`)
    } catch (err: unknown) {
      setGalat(err instanceof Error ? err.message : 'Gagal membuat tugas praktik')
    } finally {
      setBusy(false)
    }
  }


  if (!boleh) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Akses terbatas</p>
        <p className="mt-1 text-sm text-slate-600">Hanya wali 6A/6B atau akun uji sistem.</p>
        <Link to="/ujian-sekolah" className="mt-3 inline-block text-sm font-bold text-cyan-800">
          ← Ujian Sekolah
        </Link>
      </div>
    )
  }

  return (
    <div className="us-dash space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to="/ujian-sekolah" className="text-sm font-semibold text-cyan-800 hover:underline">
            ← Ujian Sekolah
          </Link>
          <h1 className="mt-2 text-xl font-bold text-slate-900 sm:text-2xl">Praktik / Proyek</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Ujian praktik Ujian Sekolah. Data memakai mekanisme tugas, tetapi hanya mapel{' '}
            <code className="text-xs">US …</code> dan dikelola dari sini — tidak bercampur katalog Tugas
            kelas biasa.
          </p>
        </div>
        <button
          type="button"
          className="lms-btn-primary text-sm"
          onClick={() => {
            setTampilForm((v) => !v)
            setGalat('')
          }}
        >
          {tampilForm ? 'Tutup form' : '+ Tugas praktik baru'}
        </button>
      </div>

      {galat && <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{galat}</div>}
      {info && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{info}</div>}

      {tampilForm && (
        <form onSubmit={simpanBaru} className="us-dash-bentuk-kartu space-y-3 border border-cyan-200 bg-white">
          <h2 className="text-base font-bold text-slate-800">Tugas praktik baru</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-semibold text-slate-700">Kelas</span>
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                value={form.kelas}
                onChange={(e) => setForm((f) => ({ ...f, kelas: e.target.value }))}
              >
                {KELAS_US.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm">
              <span className="font-semibold text-slate-700">Mapel US</span>
              <select
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
                value={form.mapel}
                onChange={(e) => setForm((f) => ({ ...f, mapel: e.target.value }))}
              >
                {MAPEL_US.map((m) => (
                  <option key={m} value={m}>
                    {LABEL_MAPEL_US[m] ?? m}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Judul</span>
            <input
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              value={form.judul}
              onChange={(e) => setForm((f) => ({ ...f, judul: e.target.value }))}
              placeholder="Mis. Praktik IPAS — Percobaan sederhana"
              maxLength={200}
              required
            />
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Jenis</span>
            <select
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 sm:max-w-xs"
              value={form.jenis}
              onChange={(e) =>
                setForm((f) => ({ ...f, jenis: e.target.value === 'proyek' ? 'proyek' : 'mapel' }))
              }
            >
              <option value="mapel">Praktik mapel</option>
              <option value="proyek">Proyek</option>
            </select>
          </label>
          <label className="block text-sm">
            <span className="font-semibold text-slate-700">Deskripsi singkat (opsional)</span>
            <textarea
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2"
              rows={2}
              value={form.deskripsi}
              onChange={(e) => setForm((f) => ({ ...f, deskripsi: e.target.value }))}
              maxLength={2000}
            />
          </label>
          <p className="text-xs text-slate-500">
            Setelah disimpan sebagai draf, Anda diarahkan ke halaman detail untuk melengkapi instruksi,
            bukti pengumpulan, rubrik, dan status aktif siswa. Entry tetap dari Ujian Sekolah.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="lms-btn-primary text-sm" disabled={busy}>
              {busy ? 'Menyimpan…' : 'Simpan draf'}
            </button>
            <button
              type="button"
              className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700"
              onClick={() => setTampilForm(false)}
              disabled={busy}
            >
              Batal
            </button>
          </div>
        </form>
      )}

      <div className="flex flex-wrap gap-2">
        <select
          className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
          value={filterKelas}
          onChange={(e) => setFilterKelas(e.target.value)}
        >
          <option value="semua">Semua kelas</option>
          {KELAS_US.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
        <select
          className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
          value={filterMapel}
          onChange={(e) => setFilterMapel(e.target.value)}
        >
          <option value="semua">Semua mapel US</option>
          {MAPEL_US.map((m) => (
            <option key={m} value={m}>
              {LABEL_MAPEL_US[m] ?? m}
            </option>
          ))}
        </select>
      </div>

      {list === null && <p className="text-sm text-slate-500">Memuat…</p>}
      {list && terfilter.length === 0 && (
        <div className="us-dash-bentuk-kartu text-sm text-slate-600">
          Belum ada tugas praktik US. Klik <strong>+ Tugas praktik baru</strong> untuk membuat.
        </div>
      )}

      {terfilter.length > 0 && (
        <ul className="space-y-2">
          {terfilter.map((t) => {
            const st = normalisasiStatusTugas(t.statusTugas, t.aktif)
            return (
              <li
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-150 bg-white px-4 py-3 shadow-sm"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{t.judul}</p>
                  <p className="text-xs text-slate-500">
                    {t.kelas} · {LABEL_MAPEL_US[t.mapel] ?? t.mapel} · {LABEL_STATUS_TUGAS[st]}
                    {t.jenis === 'proyek' ? ' · Proyek' : ''}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Link
                    to={`/tugas/${t.id}?dari=ujian-sekolah`}
                    className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-cyan-800"
                  >
                    Atur / nilai
                  </Link>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
