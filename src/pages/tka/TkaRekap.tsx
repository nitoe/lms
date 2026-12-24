import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import {
  EMAIL_AKSES_KHUSUS_TKA,
  LABEL_MAPEL_TKA,
  mapelTkaUntukTahap,
  adalahAdminTka,
  bolehAksesTkaStaf,
  bolehPublishTkaOrtu,
  kelasRekapTkaBolehDilihat,
  type MapelTkaNama,
} from '../../lib/tkaAkses'
import { bangunRekapTka } from '../../lib/rekapTka'
import {
  bangunRankingGabungan,
  hitungRataRata,
  mapelUntukRata,
  muatStatusPublikasi,
  publikasikanTkaOrtu,
  tarikPublikasiTkaOrtu,
} from '../../lib/tkaPublikasi'
import { KKM_TKA } from '../../lib/sebaranTka'
import { blobCsv, blobXlsx, unduhBlob } from '../../lib/exportTabel'
import {
  namaBerkasTka,
  susunBerkasTka,
  susunLembarMapel,
  susunLembarRekap,
} from '../../lib/exportRekapTka'
import type { NilaiOrtuTka, TkaPeringkatBaris, TkaPublikasiDok } from '../../types/tkaPublikasi'
import {
  DAFTAR_TAHAP_TRYOUT_TKA,
  NAMA_TAHAP_TRYOUT_TKA,
  type TahapTryOutTka,
} from '../../types/kuis'
import type { BarisRekapTka, SelNilaiTka } from '../../types/rekapTka'
import type { KuisLms } from '../../types/kuis'
import TkaRekapMapel from './TkaRekapMapel'
import AnalisisOrtuRekapPanel from '../../components/AnalisisOrtuRekapPanel'
import '../../styles/tka.css'

const LABEL_SINGKAT: Record<MapelTkaNama, string> = {
  'TKA Bahasa Indonesia': 'BI',
  'TKA Matematika': 'MTK',
  'TKA IPA': 'IPA',
}

const KUNCI_ORTU: Record<MapelTkaNama, 'BI' | 'MTK' | 'IPA'> = {
  'TKA Bahasa Indonesia': 'BI',
  'TKA Matematika': 'MTK',
  'TKA IPA': 'IPA',
}

/** Urutan tab: tiap mapel → rekap nilai akhir → peringkat (pratinjau) → publikasi portal. */
type TabRekap = MapelTkaNama | 'rekap' | 'peringkat' | 'publikasi'

function teksNilai(sel: SelNilaiTka | undefined): string {
  if (!sel || sel.nilai == null) return '—'
  const n = sel.nilai
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function teksAngka(n: number | null): string {
  if (n == null) return '—'
  return Number.isInteger(n) ? String(n) : n.toLocaleString('id-ID', { maximumFractionDigits: 1 })
}

function nilaiOrtu(r: BarisRekapTka): NilaiOrtuTka {
  return {
    BI: r.perMapel['TKA Bahasa Indonesia']?.nilai ?? null,
    MTK: r.perMapel['TKA Matematika']?.nilai ?? null,
    IPA: r.perMapel['TKA IPA']?.nilai ?? null,
  }
}

export default function TkaRekap() {
  const { user, profil } = useAuth()
  const boleh = bolehAksesTkaStaf(user, profil)
  const kelasIzin = useMemo(() => kelasRekapTkaBolehDilihat(user, profil), [user, profil])
  const adminTka = adalahAdminTka(user, profil)

  const [tab, setTab] = useState<TabRekap>('TKA Matematika')
  const [tahap, setTahap] = useState<TahapTryOutTka>('I')
  const mapelTahap = mapelTkaUntukTahap(tahap)
  const [kelasFilter, setKelasFilter] = useState<string>('semua')
  const [baris, setBaris] = useState<BarisRekapTka[] | null>(null)
  const [kuisPerMapel, setKuisPerMapel] = useState<Record<MapelTkaNama, KuisLms[]> | null>(null)
  const [peringatanSebaran, setPeringatanSebaran] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [statusPub, setStatusPub] = useState<Record<string, TkaPublikasiDok | null>>({})
  const [busyPub, setBusyPub] = useState(false)
  const [catatanOrtu, setCatatanOrtu] = useState('')
  const [kelasPublish, setKelasPublish] = useState<string>('')

  const muat = useCallback(async () => {
    if (!boleh || kelasIzin.length === 0) return
    setLoading(true)
    setError('')
    setInfo('')
    try {
      const hasilRekap = await bangunRekapTka({
        tahap,
        kelasList: kelasIzin,
      })
      setBaris(hasilRekap.baris)
      setKuisPerMapel(hasilRekap.kuisPerMapel)
      setPeringatanSebaran(hasilRekap.peringatanSebaran || [])
      const peringatanManual = hasilRekap.peringatanManual || []
      if (peringatanManual.length) {
        setError(peringatanManual.join(' · '))
      }
      // Status publikasi portal per kelas izin
      const st: Record<string, TkaPublikasiDok | null> = {}
      await Promise.all(
        kelasIzin.map(async (k) => {
          st[k] = await muatStatusPublikasi(k, tahap)
        }),
      )
      setStatusPub(st)
      if (!kelasPublish || !kelasIzin.includes(kelasPublish)) {
        setKelasPublish(kelasIzin[0] || '')
      }
    } catch (e) {
      setBaris(null)
      setError(e instanceof Error ? e.message : 'Gagal memuat rekap.')
    } finally {
      setLoading(false)
    }
  }, [boleh, kelasIzin, tahap])

  useEffect(() => {
    void muat()
  }, [muat])

  const tampil = useMemo(() => {
    if (!baris) return []
    if (kelasFilter === 'semua') return baris
    return baris.filter((r) => r.kelas === kelasFilter)
  }, [baris, kelasFilter])

  const ringkas = useMemo(() => {
    const avg = (mapel: MapelTkaNama) => {
      const vals = tampil
        .map((r) => r.perMapel[mapel]?.nilai)
        .filter((v): v is number => typeof v === 'number' && !Number.isNaN(v))
      if (!vals.length) return null
      return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 10) / 10
    }
    return {
      jumlah: tampil.length,
      bi: avg('TKA Bahasa Indonesia'),
      mtk: avg('TKA Matematika'),
      ipa: avg('TKA IPA'),
    }
  }, [tampil])

  /** Ringkasan kesiapan publikasi untuk kelas yang dipilih. */
  const kesiapan = useMemo(() => {
    const k = kelasPublish || kelasIzin[0] || ''
    const rows = (baris ?? []).filter((r) => String(r.kelas).toUpperCase() === k)
    return {
      kelas: k,
      jumlah: rows.length,
      perMapel: mapelTkaUntukTahap(tahap).map((m) => ({
        mapel: m,
        nilai: rows.filter((r) => r.perMapel[m]?.nilai != null).length,
        sebaran: rows.filter((r) => r.perMapel[m]?.sebaran != null).length,
      })),
      wajib: mapelUntukRata(tahap),
    }
  }, [baris, kelasPublish, kelasIzin, tahap])

  /**
   * Pratinjau ranking gabungan dari data rekap LIVE (belum perlu publish).
   * Logika sama dengan publikasi portal: bangunRankingGabungan + mapelUntukRata(tahap).
   * Sumber = seluruh `baris` yang boleh dilihat akun ini (admin: 6A+6B; wali: rombelnya).
   */
  const pratinjauRanking = useMemo(() => {
    if (!baris || baris.length === 0) {
      return {
        ranked: [] as TkaPeringkatBaris[],
        jumlahPeserta: 0,
        belumLengkap: [] as BarisRekapTka[],
        kelasTercover: [] as string[],
        mapelRata: mapelUntukRata(tahap),
      }
    }
    const peserta = baris.map((r) => ({
      siswaId: r.siswaId,
      siswaNama: r.siswaNama,
      kelas: r.kelas,
      nilai: nilaiOrtu(r),
      perMapel: r.perMapel,
    }))
    const { ranked, jumlahPeserta } = bangunRankingGabungan(tahap, peserta)
    const idRanked = new Set(ranked.map((x) => x.siswaId))
    const belumLengkap = baris
      .filter((r) => !idRanked.has(r.siswaId))
      .slice()
      .sort(
        (a, b) =>
          a.kelas.localeCompare(b.kelas) || a.siswaNama.localeCompare(b.siswaNama, 'id'),
      )
    const kelasTercover = [...new Set(baris.map((r) => String(r.kelas).toUpperCase()))].sort()
    return {
      ranked,
      jumlahPeserta,
      belumLengkap,
      kelasTercover,
      mapelRata: mapelUntukRata(tahap),
    }
  }, [baris, tahap])

  /** Filter tampilan peringkat (peringkat global tetap dari seluruh baris). */
  const rankingTampil = useMemo(() => {
    if (kelasFilter === 'semua') return pratinjauRanking.ranked
    return pratinjauRanking.ranked.filter((r) => r.kelas === kelasFilter)
  }, [pratinjauRanking.ranked, kelasFilter])

  /** Ekspor ke Excel (semua lembar) atau CSV (tab yang sedang dibuka). Mengikuti filter tahap & kelas. */
  function ekspor(format: 'xlsx' | 'csv') {
    if (!baris || tampil.length === 0) return
    setError('')
    try {
      const kelasLabel = kelasFilter === 'semua' ? kelasIzin.join(' + ') : kelasFilter
      const rata = (r: BarisRekapTka) => hitungRataRata(nilaiOrtu(r), tahap)
      if (format === 'xlsx') {
        const lembar = susunBerkasTka({ baris: tampil, tahap, kelasLabel, rata })
        unduhBlob(blobXlsx(lembar), namaBerkasTka(tahap, kelasLabel, 'xlsx'))
        setInfo(`Excel diunduh: ${lembar.length} lembar, ${tampil.length} siswa (${kelasLabel}).`)
        return
      }
      const mapelTab = (mapelTahap as readonly string[]).includes(tabEfektif) ? (tabEfektif as MapelTkaNama) : null
      const lembar = mapelTab ? susunLembarMapel(tampil, mapelTab) : susunLembarRekap(tampil, rata)
      unduhBlob(
        blobCsv(lembar),
        namaBerkasTka(tahap, kelasLabel, 'csv', mapelTab ? LABEL_MAPEL_TKA[mapelTab] : 'nilai-akhir'),
      )
      setInfo(`CSV diunduh: ${lembar.nama}, ${tampil.length} siswa (${kelasLabel}).`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mengekspor.')
    }
  }

  async function handlePublish() {
    const k = kelasPublish || kelasIzin[0]
    if (!k || !bolehPublishTkaOrtu(user, profil, k)) {
      setError('Anda tidak berwenang mempublikasikan kelas ini.')
      return
    }
    if (
      !window.confirm(
        `Publikasikan Try Out tahap ${tahap} kelas ${k} ke portal orang tua?\n` +
          `Nilai dan sebaran capaian disalin (snapshot). Ranking 10 besar dihitung dari gabungan 6A+6B.`,
      )
    ) {
      return
    }
    setBusyPub(true)
    setError('')
    setInfo('')
    try {
      const hasil = await publikasikanTkaOrtu({
        kelas: k,
        tahap,
        catatanOrtu,
        namaGuru: profil?.nama,
      })
      setInfo(
        `Dipublikasikan: ${hasil.jumlahSiswa} siswa kelas ${k}. ` +
          `Peserta ranking gabungan 6A+6B: ${hasil.jumlahRanking} dari ${hasil.jumlahSiswaGabungan} siswa.` +
          (hasil.sementara
            ? ' Peringkat masih SEMENTARA karena belum semua siswa memiliki nilai lengkap untuk tahap ini.'
            : '') +
          (hasil.kelasLainTertunda
            ? ' Peringkat kelas paralel belum bisa diselaraskan dari akun ini; minta wali kelas lainnya mempublikasikan ulang (portal sementara menampilkan «sedang diperbarui»).'
            : ''),
      )
      await muat()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal mempublikasikan.')
    } finally {
      setBusyPub(false)
    }
  }

  async function handleTarik() {
    const k = kelasPublish || kelasIzin[0]
    if (!k || !bolehPublishTkaOrtu(user, profil, k)) {
      setError('Anda tidak berwenang menarik publikasi kelas ini.')
      return
    }
    if (!window.confirm(`Tarik publikasi tahap ${tahap} kelas ${k} dari portal orang tua?`)) return
    setBusyPub(true)
    setError('')
    setInfo('')
    try {
      await tarikPublikasiTkaOrtu({ kelas: k, tahap, namaGuru: profil?.nama })
      setInfo(`Publikasi kelas ${k} tahap ${tahap} ditarik.`)
      await muat()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menarik publikasi.')
    } finally {
      setBusyPub(false)
    }
  }

  if (!boleh) {
    return (
      <div className="lms-empty">
        <p className="font-medium text-slate-700">Akses TKA terbatas</p>
        <p className="mt-1 text-sm text-slate-600">
          Rekap ini hanya untuk wali kelas 6A/6B atau akun uji sistem.
        </p>
        <Link to="/tka" className="mt-3 inline-block text-sm font-semibold text-muh-600 hover:underline">
          ← Kembali ke TKA
        </Link>
      </div>
    )
  }

  const tabList: { id: TabRekap; label: string }[] = [
    ...mapelTahap.map((m) => ({ id: m as TabRekap, label: LABEL_MAPEL_TKA[m] })),
    { id: 'rekap', label: 'Rekap nilai akhir' },
    { id: 'peringkat', label: 'Peringkat' },
    { id: 'publikasi', label: 'Publikasi ke portal' },
  ]
  // Jika tab IPA tersisa setelah ganti tahap non-II, pakai mapel pertama aktif.
  const tabEfektif: TabRekap = tabList.some((t) => t.id === tab) ? tab : (mapelTahap[0] as TabRekap)

  return (
    <div className="tka-rekap space-y-4">
      <div className="tka-rekap-header">
        <div>
          <Link to="/tka" className="tka-rekap-breadcrumb">
            ← Dashboard TKA
          </Link>
          <h1 className="tka-rekap-title">Rekap Nilai Try Out TKA</h1>
          <p className="tka-rekap-sub">
            Per mata pelajaran: nilai akhir + sebaran kompetensi. Otomatis dari kuis LMS dengan tahap
            yang sama; bisa diisi/diimpor manual jika try out di luar LMS.
          </p>
        </div>
        <div className="tka-rekap-ekspor">
          <button
            type="button"
            className="lms-btn-secondary text-sm"
            disabled={loading || !baris || tampil.length === 0}
            onClick={() => ekspor('xlsx')}
            title="Semua lembar: rekap nilai akhir, tiap mata pelajaran (dengan sebaran kompetensi), keterangan"
          >
            Unduh Excel
          </button>
          <button
            type="button"
            className="lms-btn-secondary text-sm"
            disabled={loading || !baris || tampil.length === 0}
            onClick={() => ekspor('csv')}
            title="Tab yang sedang dibuka · titik koma, UTF-8 (siap dibuka di Excel Indonesia)"
          >
            Unduh CSV
          </button>
          <button
            type="button"
            className="lms-btn-secondary text-sm"
            disabled={loading}
            onClick={() => void muat()}
          >
            {loading ? 'Memuat…' : 'Muat ulang'}
          </button>
        </div>
      </div>

      <div className="tka-rekap-meta-row">
        <div className="tka-rekap-akses">
          {adminTka ? (
            <p>
              Akses <strong>admin TKA</strong> ({EMAIL_AKSES_KHUSUS_TKA}): rekap siswa{' '}
              <strong>6A dan 6B</strong>.
            </p>
          ) : (
            <p>
              Rekap terbatas pada kelas yang Anda wali:{' '}
              <strong>{kelasIzin.join(', ') || '—'}</strong>. Guru 6A tidak melihat siswa 6B, dan
              sebaliknya.
            </p>
          )}
        </div>
        <div className="tka-rekap-hint-manual" role="note">
          Nilai akhir berasal dari kuis LMS (otomatis) atau impor. Tidak diubah manual di tabel rekap.
          <strong>Try Out I &amp; II</strong> terkunci sebagai nilai tetap (migrasi/impor yang sudah
          dipublish). Try out III+ di luar LMS: impor admin atau panel sebaran kompetensi di tab mapel.
        </div>
      </div>

      <div className="tka-rekap-controls">
        <div className="tka-rekap-toolbar">
          <label className="tka-rekap-field">
            <span>Tahap Try Out</span>
            <select
              value={tahap}
              onChange={(e) => setTahap(e.target.value as TahapTryOutTka)}
              className="lms-input"
            >
              {DAFTAR_TAHAP_TRYOUT_TKA.map((t) => (
                <option key={t} value={t}>
                  {NAMA_TAHAP_TRYOUT_TKA[t]}
                </option>
              ))}
            </select>
          </label>
          <label className="tka-rekap-field">
            <span>Kelas</span>
            <select
              value={kelasFilter}
              onChange={(e) => setKelasFilter(e.target.value)}
              className="lms-input"
            >
              <option value="semua">Semua ({kelasIzin.join(', ')})</option>
              {kelasIzin.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="tka-tabs" role="tablist" aria-label="Rekap TKA per mata pelajaran">
        {tabList.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tabEfektif === t.id}
            className={tabEfektif === t.id ? 'tka-tab tka-tab--aktif' : 'tka-tab'}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
          {info}
        </div>
      )}
      {peringatanSebaran.length > 0 && (tab as string) !== 'rekap' && (
        <div className="tka-rekap-hint-manual" role="note">
          <strong>Label soal belum lengkap:</strong>
          <ul className="mt-1 list-disc pl-5">
            {peringatanSebaran.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      )}

      {loading && !baris && <div className="lms-empty">Memuat rekap…</div>}

      {baris && baris.length === 0 && (
        <div className="lms-empty">Tidak ada siswa di kelas yang diizinkan.</div>
      )}

      {baris && baris.length > 0 && (mapelTahap as readonly string[]).includes(tabEfektif) && (
        <TkaRekapMapel
          key={tabEfektif}
          mapel={tabEfektif as MapelTkaNama}
          tahap={tahap}
          baris={baris ?? []}
          kelasIzin={kelasIzin}
          kelasFilter={kelasFilter}
          kuis={kuisPerMapel?.[tabEfektif as MapelTkaNama] ?? []}
          namaGuru={profil?.nama}
          onReload={muat}
          onError={setError}
          onInfo={setInfo}
        />
      )}

      {tabEfektif === 'rekap' && tampil.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">
            Rekap <strong>nilai akhir</strong> mata pelajaran tahap ini. Rata-rata mengikuti aturan
            ranking portal:{' '}
            {tahap === 'II' ? 'tahap II = BI + MTK + IPA' : `tahap ${tahap} = BI + MTK`}. Untuk melihat
            atau mengubah sebaran kompetensi, buka tab mata pelajarannya.
          </p>
          <div className="tka-rekap-stats" aria-label="Ringkasan rekap">
            <div className="tka-rekap-stat tka-rekap-stat--siswa">
              <span className="tka-rekap-stat-label">Siswa</span>
              <span className="tka-rekap-stat-value">{ringkas.jumlah}</span>
              <span className="tka-rekap-stat-hint">di filter aktif</span>
            </div>
            <div className="tka-rekap-stat tka-rekap-stat--bi">
              <span className="tka-rekap-stat-label">Rata-rata BI</span>
              <span className="tka-rekap-stat-value">{ringkas.bi == null ? '—' : ringkas.bi}</span>
              <span className="tka-rekap-stat-hint">skala 100</span>
            </div>
            <div className="tka-rekap-stat tka-rekap-stat--mtk">
              <span className="tka-rekap-stat-label">Rata-rata MTK</span>
              <span className="tka-rekap-stat-value">{ringkas.mtk == null ? '—' : ringkas.mtk}</span>
              <span className="tka-rekap-stat-hint">skala 100</span>
            </div>
            {tahap === 'II' && (
            <div className="tka-rekap-stat tka-rekap-stat--ipa">
              <span className="tka-rekap-stat-label">Rata-rata IPA</span>
              <span className="tka-rekap-stat-value">{ringkas.ipa == null ? '—' : ringkas.ipa}</span>
              <span className="tka-rekap-stat-hint">skala 100</span>
            </div>
            )}
          </div>
          <div className="tka-rekap-table-wrap">
            <table className="tka-rekap-table tka-sb-table">
              <thead>
                <tr>
                  <th className="tka-rekap-th-nama">Siswa</th>
                  <th>Kelas</th>
                  {mapelTahap.map((m) => {
                    const cls =
                      m === 'TKA Bahasa Indonesia'
                        ? 'tka-rekap-th-nilai tka-rekap-th-bi'
                        : m === 'TKA Matematika'
                          ? 'tka-rekap-th-nilai tka-rekap-th-mtk'
                          : 'tka-rekap-th-nilai tka-rekap-th-ipa'
                    return (
                      <th key={m} className={cls}>
                        {LABEL_SINGKAT[m]}
                      </th>
                    )
                  })}
                  <th>Rata-rata</th>
                </tr>
              </thead>
              <tbody>
                {tampil.map((r) => {
                  const rata = hitungRataRata(nilaiOrtu(r), tahap)
                  return (
                    <tr key={`${r.kelas}-${r.siswaId}`}>
                      <td className="tka-rekap-nama">{r.siswaNama}</td>
                      <td className="tka-rekap-kelas">{r.kelas}</td>
                      {mapelTahap.map((m) => {
                        const sel = r.perMapel[m]
                        return (
                          <td key={m} className="tka-sb-hitung">
                            {teksNilai(sel)}
                          </td>
                        )
                      })}
                      <td className="tka-sb-hitung">
                        <b>{teksAngka(rata)}</b>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td className="tka-rekap-nama" colSpan={2}>
                    Rata-rata kelas ({kelasFilter === 'semua' ? kelasIzin.join(' + ') : kelasFilter})
                  </td>
                  {mapelTahap.map((m) => {
                    const v = tampil
                      .map((r) => r.perMapel[m]?.nilai)
                      .filter((n): n is number => typeof n === 'number')
                    const rata = v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null
                    return (
                      <td key={m} className="tka-sb-hitung">
                        <b>{teksAngka(rata)}</b>
                        <span className="tka-sb-sub">
                          {v.length} siswa · tuntas {v.filter((n) => n >= KKM_TKA).length}
                        </span>
                      </td>
                    )
                  })}
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {tabEfektif === 'peringkat' && baris && (
        <div className="space-y-3">
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
            <p className="text-sm font-semibold text-slate-800">
              Pratinjau peringkat · {NAMA_TAHAP_TRYOUT_TKA[tahap]}
            </p>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Dihitung dari <strong>nilai rekap saat ini</strong> (otomatis + manual), dengan rumus
              yang sama saat publikasi ke portal: rata-rata{' '}
              {pratinjauRanking.mapelRata.join(' + ')}
              {tahap === 'II' ? ' (tahap II menyertakan IPA)' : ' (tanpa IPA)'}. Peringkat{' '}
              <strong>unik</strong> (tidak ada rank ganda). Jika rata-rata sama, diurutkan capaian
              kompetensi L3 → L2 → L1 (gabungan mapel ranking).{' '}
              <strong>Belum perlu mempublikasikan</strong> — pratinjau sebelum tab Publikasi ke portal.
            </p>
            <ul className="mt-2 flex flex-wrap gap-2 text-[11px] text-slate-600">
              <li className="rounded-full bg-slate-100 px-2.5 py-0.5 ring-1 ring-slate-200">
                Masuk ranking: <strong className="text-slate-900">{pratinjauRanking.jumlahPeserta}</strong>
              </li>
              <li className="rounded-full bg-slate-100 px-2.5 py-0.5 ring-1 ring-slate-200">
                Belum lengkap mapel ranking:{' '}
                <strong className="text-slate-900">{pratinjauRanking.belumLengkap.length}</strong>
              </li>
              <li className="rounded-full bg-slate-100 px-2.5 py-0.5 ring-1 ring-slate-200">
                Kelas dalam data: <strong className="text-slate-900">{pratinjauRanking.kelasTercover.join(', ') || '—'}</strong>
              </li>
              {pratinjauRanking.kelasTercover.length < 2 && (
                <li className="rounded-full bg-amber-50 px-2.5 py-0.5 text-amber-900 ring-1 ring-amber-200">
                  Portal memakai gabungan 6A+6B. Data kelas lain belum ada di rekap akun ini — ranking
                  pratinjau bisa berbeda dari ranking portal.
                </li>
              )}
            </ul>
          </div>

          {rankingTampil.length === 0 ? (
            <div className="lms-empty">
              Belum ada siswa dengan nilai lengkap untuk ranking
              ({pratinjauRanking.mapelRata.join(' + ')}). Lengkapi nilai di tab mata pelajaran atau
              Rekap nilai akhir.
            </div>
          ) : (
            <div className="tka-rekap-table-wrap">
              <table className="tka-rekap-table tka-rank-table">
                <thead>
                  <tr>
                    <th scope="col" className="tka-rank-col-rank">
                      Rank
                    </th>
                    <th scope="col" className="tka-rank-col-nama">
                      Nama
                    </th>
                    <th scope="col" className="tka-rank-col-kelas">
                      Kelas
                    </th>
                    {pratinjauRanking.mapelRata.includes('BI') && (
                      <th scope="col" className="tka-rank-col-num">
                        BI
                      </th>
                    )}
                    {pratinjauRanking.mapelRata.includes('MTK') && (
                      <th scope="col" className="tka-rank-col-num">
                        MTK
                      </th>
                    )}
                    {pratinjauRanking.mapelRata.includes('IPA') && (
                      <th scope="col" className="tka-rank-col-num">
                        IPA
                      </th>
                    )}
                    <th scope="col" className="tka-rank-col-num tka-rank-col-rata">
                      Rata-rata
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rankingTampil.map((r) => {
                    const top10 = r.peringkat <= 10
                    return (
                      <tr
                        key={r.siswaId}
                        className={top10 ? 'tka-rank-row tka-rank-row--top' : 'tka-rank-row'}
                      >
                        <td className="tka-rank-col-rank">
                          {top10 ? (
                            <span className="tka-rank-badge">{r.peringkat}</span>
                          ) : (
                            <span className="tka-rank-plain">{r.peringkat}</span>
                          )}
                        </td>
                        <td className="tka-rank-col-nama tka-rekap-nama">{r.siswaNama}</td>
                        <td className="tka-rank-col-kelas">{r.kelas}</td>
                        {pratinjauRanking.mapelRata.includes('BI') && (
                          <td className="tka-rank-col-num">{teksAngka(r.nilai.BI ?? null)}</td>
                        )}
                        {pratinjauRanking.mapelRata.includes('MTK') && (
                          <td className="tka-rank-col-num">{teksAngka(r.nilai.MTK ?? null)}</td>
                        )}
                        {pratinjauRanking.mapelRata.includes('IPA') && (
                          <td className="tka-rank-col-num">{teksAngka(r.nilai.IPA ?? null)}</td>
                        )}
                        <td className="tka-rank-col-num tka-rank-col-rata">
                          {teksAngka(r.rataRata)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {pratinjauRanking.belumLengkap.length > 0 && (
            <details className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold text-amber-950">
                Siswa belum masuk ranking ({pratinjauRanking.belumLengkap.length}) — nilai mapel
                ranking belum lengkap
              </summary>
              <p className="mt-1 text-xs text-amber-900/80">
                Butuh nilai pada: {pratinjauRanking.mapelRata.join(', ')}. Setelah dilengkapi,
                peringkat di tab ini ikut berubah (tanpa publish).
              </p>
              <ul className="mt-2 max-h-48 overflow-y-auto text-sm text-slate-800 space-y-0.5">
                {pratinjauRanking.belumLengkap.map((r) => {
                  const n = nilaiOrtu(r)
                  const gap = pratinjauRanking.mapelRata.filter((k) => n[k] == null)
                  return (
                    <li key={r.siswaId}>
                      <span className="font-medium">{r.siswaNama}</span>
                      <span className="text-slate-500"> · {r.kelas}</span>
                      <span className="text-amber-800"> · kurang: {gap.join(', ')}</span>
                    </li>
                  )
                })}
              </ul>
            </details>
          )}
        </div>
      )}

      {tabEfektif === 'publikasi' && (
        <div className="tka-pub space-y-4">
          <div className="tka-pub-intro">
            <div>
              <p className="tka-pub-intro-eyebrow">Portal orang tua · {NAMA_TAHAP_TRYOUT_TKA[tahap]}</p>
              <h2 className="tka-pub-intro-title">Kirim hasil Try Out ke orang tua</h2>
              <p className="tka-pub-intro-desc">
                Ada <strong>dua kiriman terpisah</strong>. Nilai/ranking dan analisis jawaban
                saling independen — Anda bisa mengirim salah satu saja, atau keduanya.
              </p>
            </div>
            <ol className="tka-pub-legend" aria-label="Dua jenis kiriman">
              <li>
                <span className="tka-pub-legend-no">1</span>
                <span>
                  <strong>Nilai & ranking</strong>
                  <span className="tka-pub-legend-hint">skor, sebaran, 10 besar</span>
                </span>
              </li>
              <li>
                <span className="tka-pub-legend-no tka-pub-legend-no--2">2</span>
                <span>
                  <strong>Analisis jawaban</strong>
                  <span className="tka-pub-legend-hint">per soal: jawaban, kunci, pembahasan</span>
                </span>
              </li>
            </ol>
          </div>

          {/* ── Langkah 1: nilai & ranking ── */}
          <section className="tka-pub-card" aria-labelledby="tka-pub-nilai-judul">
            <header className="tka-pub-card-head">
              <span className="tka-pub-step">1</span>
              <div className="min-w-0 flex-1">
                <h3 id="tka-pub-nilai-judul" className="tka-pub-card-title">
                  Nilai, sebaran & ranking
                </h3>
                <p className="tka-pub-card-sub">
                  Snapshot skor mapel + sebaran kompetensi + ranking 10 besar gabungan 6A/6B.
                  Hanya tahap yang dipublikasikan yang terlihat di portal.
                </p>
              </div>
              <div className="tka-pub-status-row">
                {kelasIzin.map((k) => {
                  const st = statusPub[k]
                  const ok = !!st?.published
                  return (
                    <span
                      key={k}
                      className={ok ? 'tka-pub-badge tka-pub-badge--ok' : 'tka-pub-badge'}
                      title={
                        ok
                          ? [
                              st?.publishedByNama ? `oleh ${st.publishedByNama}` : '',
                              st?.jumlahSiswa != null ? `${st.jumlahSiswa} siswa` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : 'Belum ada snapshot nilai di portal'
                      }
                    >
                      <span className="tka-pub-badge-dot" aria-hidden />
                      {k}
                      {ok ? ' live' : ' belum'}
                    </span>
                  )
                })}
              </div>
            </header>

            <div className="tka-pub-card-body">
              <div className="tka-rekap-publikasi-form">
                <label className="tka-rekap-field">
                  <span>Kelas yang dikirim</span>
                  <select
                    className="lms-input"
                    value={kelasPublish || kelasIzin[0] || ''}
                    onChange={(e) => setKelasPublish(e.target.value)}
                  >
                    {kelasIzin.map((k) => (
                      <option key={k} value={k} disabled={!bolehPublishTkaOrtu(user, profil, k)}>
                        {k}
                        {statusPub[k]?.published ? ' · sudah di portal' : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tka-rekap-field tka-rekap-field--grow">
                  <span>Catatan singkat untuk orang tua (opsional)</span>
                  <input
                    className="lms-input"
                    value={catatanOrtu}
                    onChange={(e) => setCatatanOrtu(e.target.value)}
                    maxLength={500}
                    placeholder="Mis. Fokus BI & Matematika"
                  />
                </label>
                <div className="tka-pub-actions">
                  <button
                    type="button"
                    className="lms-btn-primary text-sm"
                    disabled={
                      busyPub ||
                      loading ||
                      !kelasPublish ||
                      !bolehPublishTkaOrtu(user, profil, kelasPublish)
                    }
                    onClick={() => void handlePublish()}
                  >
                    {busyPub
                      ? 'Memproses…'
                      : statusPub[kelasPublish || '']?.published
                        ? 'Perbarui nilai di portal'
                        : 'Kirim nilai ke portal'}
                  </button>
                  {statusPub[kelasPublish || '']?.published ? (
                    <button
                      type="button"
                      className="lms-btn-secondary text-sm"
                      disabled={busyPub || loading}
                      onClick={() => void handleTarik()}
                    >
                      Tarik nilai dari portal
                    </button>
                  ) : null}
                </div>
              </div>

              {baris && (
                <div className="tka-pub-kesiapan">
                  <p className="tka-pub-kesiapan-judul">
                    Isi snapshot · {kesiapan.kelas} · {NAMA_TAHAP_TRYOUT_TKA[tahap]}
                  </p>
                  <div className="tka-rekap-table-wrap">
                    <table className="tka-rekap-table tka-sb-table">
                      <thead>
                        <tr>
                          <th className="tka-rekap-th-nama">Mata pelajaran</th>
                          <th>Siswa bernilai</th>
                          <th>Ada sebaran</th>
                          <th>Masuk ranking</th>
                        </tr>
                      </thead>
                      <tbody>
                        {kesiapan.perMapel.map((p) => (
                          <tr key={p.mapel}>
                            <td className="tka-rekap-nama">{LABEL_MAPEL_TKA[p.mapel]}</td>
                            <td className="tka-sb-hitung">
                              {p.nilai} / {kesiapan.jumlah}
                            </td>
                            <td className="tka-sb-hitung">
                              {p.sebaran} / {kesiapan.jumlah}
                            </td>
                            <td className="tka-sb-hitung">
                              {kesiapan.wajib.includes(KUNCI_ORTU[p.mapel]) ? 'ya' : 'tidak'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="tka-pub-kesiapan-hint">
                    Setelah mengubah nilai atau sebaran di tab mapel, tekan{' '}
                    <em>Perbarui nilai di portal</em> agar orang tua melihat data terbaru.
                  </p>
                </div>
              )}
            </div>
          </section>

          {/* ── Langkah 2: analisis jawaban ── */}
          <AnalisisOrtuRekapPanel
            tahap={tahap}
            kelas={kelasPublish || kelasIzin[0] || ''}
            baris={baris ?? []}
            kuisPerMapel={kuisPerMapel}
            mapelTahap={mapelTahap}
          />
        </div>
      )}
    </div>
  )
}
