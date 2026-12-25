import { useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { daftarRuangKelas, parseRuangId } from '../lib/kelasLms'
import { kunciRuang, useRingkasanRuang } from '../lib/ringkasanRuang'
import { adalahMapelTka, bolehBukaRuangTka, materiTkaUntuk } from '../lib/tkaAkses'
import {
  adalahMapelUs,
  bolehAksesUsStaf,
  LABEL_MAPEL_US,
} from '../lib/ujianSekolahAkses'
import { KELAS_LOMBA_BANK } from '../lib/lombaAkses'
import { aksenMapel, inisialMapel } from '../lib/uiAksen'
import { KUNCI_SAMPUL_RUANG, muatSampulTpMap } from '../lib/materi'
import MateriPanel from '../components/MateriPanel'
import KuisPanel from '../components/KuisPanel'
import BankSoalPanel from '../components/BankSoalPanel'
import PengumumanPanel from '../components/PengumumanPanel'
import { IkonBankSoal, IkonKuis, IkonMateri, IkonPengumuman, IkonTugas } from '../components/ikonRuang'
import '../styles/tka.css'
import '../styles/us.css'
import '../styles/ruang.css'

type TabId = 'pengumuman' | 'materi' | 'kuis' | 'soal'

const TABS: { id: TabId; label: string; ikon: ReactNode }[] = [
  { id: 'pengumuman', label: 'Pengumuman', ikon: <IkonPengumuman size={16} /> },
  { id: 'materi', label: 'Materi', ikon: <IkonMateri size={16} /> },
  { id: 'kuis', label: 'Kuis', ikon: <IkonKuis size={16} /> },
  { id: 'soal', label: 'Bank Soal', ikon: <IkonBankSoal size={16} /> },
]

/** Ringkas deskripsi hero per mapel TKA. */
function leadTka(mapel: string): string {
  if (mapel === 'TKA IPA') {
    return 'Bank soal & kuis TKA IPA untuk 6A dan 6B — Fase B & C, pengetahuan dan keterampilan proses sains.'
  }
  if (mapel === 'TKA Matematika') {
    return 'Bank soal & kuis TKA Matematika untuk 6A dan 6B — bilangan, geometri & pengukuran, data.'
  }
  if (mapel === 'TKA Bahasa Indonesia') {
    return 'Bank soal & kuis TKA Bahasa Indonesia untuk 6A dan 6B — tekstual, inferensial, evaluasi & apresiasi.'
  }
  return 'Bank soal dan kuis TKA (berlaku untuk 6A & 6B)'
}

function leadUs(mapel: string): string {
  const label = LABEL_MAPEL_US[mapel] ?? mapel.replace(/^US\s+/, '')
  return `Materi, bank soal, dan kuis Ujian Sekolah ${label} untuk 6A dan 6B — terpisah dari ruang kelas biasa.`
}

function tabAwalDari(
  ruangTka: boolean,
  ruangUs: boolean,
  tabAwal: string | null,
): TabId {
  if (ruangTka) {
    return tabAwal === 'kuis' ? 'kuis' : 'soal'
  }
  if (ruangUs) {
    if (tabAwal === 'soal' || tabAwal === 'kuis' || tabAwal === 'materi') return tabAwal
    return 'materi'
  }
  if (tabAwal === 'soal' || tabAwal === 'kuis' || tabAwal === 'pengumuman') return tabAwal
  return 'materi'
}

export default function KelasDetail() {
  const { ruangId = '' } = useParams()
  const { user, profil } = useAuth()
  const [searchParams] = useSearchParams()
  const tabAwal = searchParams.get('tab')
  const decoded = decodeURIComponent(ruangId)
  const parsed = useMemo(() => parseRuangId(decoded), [decoded])
  /** Ruang TKA (kelas 6): hanya Bank Soal dan Kuis (ANTIREGRESI §77). */
  const ruangTka = adalahMapelTka(parsed?.mapel)
  /** Ruang Ujian Sekolah: Materi + Bank Soal + Kuis (ANTIREGRESI §Us.Ruang). */
  const ruangUsFlag = adalahMapelUs(parsed?.mapel)
  const tabsTampil = ruangTka
    ? TABS.filter((t) => t.id === 'soal' || t.id === 'kuis')
    : ruangUsFlag
      ? TABS.filter((t) => t.id === 'materi' || t.id === 'soal' || t.id === 'kuis')
      : TABS
  const [tab, setTab] = useState<TabId>(() => tabAwalDari(ruangTka, ruangUsFlag, tabAwal))
  const ruangList = useMemo(() => daftarRuangKelas(profil), [profil])
  const ruang = ruangList.find((r) => r.id === decoded)

  // Ringkasan tugas/kuis aktif ruang ini. Semua hook wajib berada di atas early return `!parsed`.
  const kelasRuang = ruang?.kelas ?? parsed?.kelas ?? ''
  const mapelRuang = ruang?.mapel ?? parsed?.mapel ?? ''
  const ruangSatu = useMemo(
    () =>
      kelasRuang && mapelRuang && !ruangTka && !ruangUsFlag
        ? [{ kelas: kelasRuang, mapel: mapelRuang }]
        : [],
    [kelasRuang, mapelRuang, ruangTka, ruangUsFlag],
  )
  const sebagaiAdmin = profil?.role === 'admin' || profil?.peranLms === 'admin'
  const { ringkas, aktif } = useRingkasanRuang(ruangSatu, sebagaiAdmin)

  const [sampulHero, setSampulHero] = useState<string | null>(null)
  useEffect(() => {
    if (!kelasRuang || !mapelRuang || ruangTka || ruangUsFlag) {
      setSampulHero(null)
      return
    }
    let batal = false
    void muatSampulTpMap(kelasRuang, mapelRuang).then((m) => {
      if (!batal) setSampulHero(m[KUNCI_SAMPUL_RUANG] ?? null)
    })
    return () => {
      batal = true
    }
  }, [kelasRuang, mapelRuang, ruangTka, ruangUsFlag])

  // Kelas bank «LB» milik modul Lomba, bukan ruang kelas: tautan lama/bookmark dialihkan ke menu Lomba.
  if (parsed?.kelas === KELAS_LOMBA_BANK) return <Navigate to="/lomba" replace />

  // TKA IPA diarsipkan tahun ini — UI guru tidak boleh membuka bank/kuis IPA (ANTIREGRESI §Tka.IpaTahunIni).
  // Data tahap II tetap ada di rekap/portal; hanya akses ruang bank yang diblok.
  if (parsed && adalahMapelTka(parsed.mapel) && !bolehBukaRuangTka(parsed.mapel)) {
    return (
      <div className="rg-halaman">
        <Link to="/tka" className="rg-link">
          ← Kembali ke TKA
        </Link>
        <div className="rg-kosong">
          <b>TKA IPA tidak diujikan tahun ini</b>
          <p>
            Mata pelajaran IPA tidak termasuk dalam TKA tahun ini. Bank soal dan kuis IPA
            tidak dapat dibuka dari antarmuka guru. Hasil Try Out tahap II yang sudah
            dilaksanakan tetap tersedia di Rekap Nilai Try Out dan portal orang tua.
          </p>
          <p className="mt-3">
            <Link to="/tka/rekap" className="font-semibold text-muh-600 hover:underline">
              Buka Rekap Nilai Try Out →
            </Link>
          </p>
        </div>
      </div>
    )
  }

  // Ujian Sekolah: hanya email khusus + wali 6A/6B (ANTIREGRESI §Us.Akses).
  if (parsed && adalahMapelUs(parsed.mapel) && !bolehAksesUsStaf(user, profil)) {
    return (
      <div className="rg-halaman">
        <Link to="/" className="rg-link">
          ← Kembali ke Beranda
        </Link>
        <div className="rg-kosong">
          <b>Akses Ujian Sekolah terbatas</b>
          <p>
            Ruang bank Ujian Sekolah hanya untuk wali kelas 6A/6B atau akun uji sistem.
          </p>
        </div>
      </div>
    )
  }

  if (!parsed) {
    return (
      <div className="rg-halaman">
        <Link to="/kelas" className="rg-link">
          ← Kembali ke daftar kelas
        </Link>
        <div className="rg-kosong">
          <b>Tautan tidak valid</b>
          <p>Tautan ruang kelas tidak valid. Kembali ke daftar kelas dan pilih ruang yang tersedia.</p>
        </div>
      </div>
    )
  }

  const judulMapel = ruang?.mapel ?? parsed.mapel
  const judulKelas = ruang?.kelas ?? parsed.kelas
  const a = aksenMapel(judulMapel)
  const materiList = ruangTka ? materiTkaUntuk(judulMapel) : []
  /** IPA punya daftar materi panjang — tampilkan lebih banyak di hero. */
  const materiTampil =
    judulMapel === 'TKA IPA' ? materiList.slice(0, 8) : materiList.slice(0, 4)
  const sisaMateri = materiList.length - materiTampil.length

  const hitungRuang = aktif ? ringkas[kunciRuang(judulKelas, judulMapel)] : undefined
  const nTugas = aktif ? (hitungRuang?.tugasAktif ?? 0) : null
  const nKuis = aktif ? (hitungRuang?.kuisAktif ?? 0) : null

  const judulTampil = ruangTka
    ? judulMapel.replace(/^TKA\s+/, '')
    : ruangUsFlag
      ? LABEL_MAPEL_US[judulMapel] ?? judulMapel.replace(/^US\s+/, '')
      : judulMapel

  function onKeyTab(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    let ke = -1
    if (e.key === 'ArrowRight') ke = (i + 1) % tabsTampil.length
    else if (e.key === 'ArrowLeft') ke = (i - 1 + tabsTampil.length) % tabsTampil.length
    else if (e.key === 'Home') ke = 0
    else if (e.key === 'End') ke = tabsTampil.length - 1
    if (ke < 0) return
    e.preventDefault()
    setTab(tabsTampil[ke].id)
    document.getElementById(`tab-${tabsTampil[ke].id}`)?.focus()
  }

  return (
    <div className="rg-halaman" style={{ '--rg-a': a.bar } as CSSProperties}>
      {/* Header cover ruang kelas */}
      <section
        className={`kelas-hero${ruangTka ? ' tka-ruang-hero' : ''}${
          judulMapel === 'TKA IPA' ? ' tka-ruang-hero--ipa' : ''
        }${ruangUsFlag ? ' us-ruang-hero' : ''}${
          sampulHero ? ' kelas-hero--sampul' : ''
        }`}
        style={
          {
            background: a.cover,
            ...(sampulHero ? { ['--kelas-sampul' as string]: `url(${sampulHero})` } : {}),
          } as CSSProperties
        }
      >
        <div className="kelas-hero-deco" aria-hidden />
        <div className="kelas-hero-inner">
          {ruangTka ? (
            <Link to="/tka" className="kelas-hero-back tka-ruang-back">
              ← Kembali ke dashboard TKA
            </Link>
          ) : ruangUsFlag ? (
            <Link to="/ujian-sekolah" className="kelas-hero-back us-ruang-back">
              ← Kembali ke Ujian Sekolah
            </Link>
          ) : (
            <Link to="/kelas" className="kelas-hero-back">
              ← Semua ruang kelas
            </Link>
          )}
          <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="kelas-hero-badge">
                  {ruangTka
                    ? 'TKA · Kelas 6'
                    : ruangUsFlag
                      ? 'Ujian Sekolah · Kelas 6'
                      : `Kelas ${judulKelas}`}
                </span>
                {ruangTka && (
                  <span className="kelas-hero-badge kelas-hero-badge--tka-bank">
                    Bank bersama 6A &amp; 6B
                  </span>
                )}
                {ruangUsFlag && (
                  <span className="kelas-hero-badge kelas-hero-badge--us-bank">
                    Bank bersama 6A &amp; 6B
                  </span>
                )}
                {!ruangTka && !ruangUsFlag && ruang?.sebagaiWali && (
                  <span className="kelas-hero-badge kelas-hero-badge--wali">Wali kelas</span>
                )}
              </div>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-white sm:text-2xl">
                {judulTampil}
              </h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-white/85">
                {ruangTka
                  ? leadTka(judulMapel)
                  : ruangUsFlag
                    ? leadUs(judulMapel)
                    : 'Materi, kuis, dan pengumuman untuk rombel ini'}
              </p>
              {ruangTka && materiTampil.length > 0 && (
                <ul className="tka-ruang-materi" aria-label="Materi TKA">
                  {materiTampil.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                  {sisaMateri > 0 && <li className="tka-ruang-materi-more">+{sisaMateri} materi</li>}
                </ul>
              )}
            </div>
            <div className="kelas-hero-mark tka-ruang-mark" style={{ color: a.coverFg }} aria-hidden>
              {inisialMapel(judulTampil)}
            </div>
          </div>
          {!ruangTka && !ruangUsFlag && (
            <div className="rg-hero-pills">
              <Link to="/tugas" className="rg-hero-pill">
                <IkonTugas size={14} />
                <b>{nTugas ?? '…'}</b> tugas aktif
              </Link>
              <button type="button" className="rg-hero-pill" onClick={() => setTab('kuis')}>
                <IkonKuis size={14} />
                <b>{nKuis ?? '…'}</b> kuis aktif
              </button>
            </div>
          )}
        </div>
      </section>

      <div
        className="rg-tabs"
        role="tablist"
        aria-label="Bagian ruang kelas"
        style={{ '--rg-a': a.bar } as CSSProperties}
      >
        {tabsTampil.map((t, i) => (
          <button
            key={t.id}
            id={`tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKeyTab(e, i)}
            className={`rg-tab${tab === t.id ? ' rg-tab--on' : ''}`}
          >
            {t.ikon}
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="min-w-0">
        {tab === 'pengumuman' && <PengumumanPanel kelas={judulKelas} mapel={judulMapel} />}
        {tab === 'materi' && <MateriPanel kelas={judulKelas} mapel={judulMapel} />}
        {tab === 'kuis' && <KuisPanel kelas={judulKelas} mapel={judulMapel} />}
        {tab === 'soal' && <BankSoalPanel kelas={judulKelas} mapel={judulMapel} ruangId={decoded} />}
      </div>
    </div>
  )
}
