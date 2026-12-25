import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { usePeriode } from '../context/PeriodeContext'
import { logout } from '../lib/auth'
import { NAMA_PERAN } from '../lib/peran'
import { labelPeriode } from '../types/periodeAkademik'
import { bolehAksesTkaStaf } from '../lib/tkaAkses'
import { bolehAksesUsStaf } from '../lib/ujianSekolahAkses'
import { adalahPemilikAi } from '../lib/pengaturanAi'

type NavItem = {
  to: string
  end?: boolean
  label: string
  icon: 'home' | 'class' | 'task' | 'quiz' | 'table' | 'kurikulum' | 'tka' | 'us' | 'lomba' | 'settings'
  soon?: boolean
}

const NAV_UTAMA: NavItem[] = [
  { to: '/', end: true, label: 'Beranda', icon: 'home' },
  { to: '/kelas', label: 'Ruang Kelas', icon: 'class' },
  { to: '/tugas', label: 'Tugas', icon: 'task' },
]

/** Rekap & Kurikulum di bagian bawah (setelah asesmen khusus). */
const NAV_REKAP: NavItem = { to: '/rekap-nilai', label: 'Rekap Nilai', icon: 'table' }

/** Menu TKA hanya tampil untuk admin TKA dan wali kelas 6 (ANTIREGRESI §76). */
const NAV_TKA: NavItem = { to: '/tka', label: 'TKA', icon: 'tka' }

/** Menu Ujian Sekolah: email khusus + wali 6A/6B (ANTIREGRESI §Us.Akses). */
const NAV_US: NavItem = { to: '/ujian-sekolah', label: 'Ujian Sekolah', icon: 'us' }

/** Menu Lomba: admin selalu; guru pengampu setelah punya lomba (lihat LombaList). */
const NAV_LOMBA: NavItem = { to: '/lomba', label: 'Lomba', icon: 'lomba' }
/** Menu Kurikulum: hanya admin LMS (dashboard + migrasi periode). */
const NAV_KURIKULUM: NavItem = { to: '/admin/kurikulum', label: 'Kurikulum', icon: 'kurikulum' }

/** Menu Pengaturan hanya tampil untuk akun pemilik AI (ANTIREGRESI §Pengaturan.SaklarAi). */
const NAV_PENGATURAN: NavItem = { to: '/pengaturan', label: 'Pengaturan', icon: 'settings' }

const LS_SIDEBAR = 'lms-sidebar-collapsed'

function bacaCollapsedAwal(pathname: string): boolean {
  try {
    const v = localStorage.getItem(LS_SIDEBAR)
    if (v === '1') return true
    if (v === '0') return false
  } catch {
    /* ignore */
  }
  // Default: ciut di editor soal agar ruang kerja maksimal
  return pathname.includes('/soal/')
}

function Icon({ name }: { name: NavItem['icon'] }) {
  const common = {
    width: 20,
    height: 20,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  switch (name) {
    case 'home':
      return (
        <svg {...common}>
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      )
    case 'class':
      return (
        <svg {...common}>
          <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
          <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
        </svg>
      )
    case 'task':
      return (
        <svg {...common}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      )
    case 'table':
      return (
        <svg {...common}>
          <path d="M3 5h18" />
          <path d="M3 12h18" />
          <path d="M3 19h18" />
          <path d="M9 5v14" />
        </svg>
      )
    case 'tka':
      return (
        <svg {...common}>
          <path d="M22 10 12 5 2 10l10 5 10-5z" />
          <path d="M6 12v5c3 2.5 9 2.5 12 0v-5" />
          <line x1="22" y1="10" x2="22" y2="16" />
        </svg>
      )
    case 'us':
      return (
        <svg {...common}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="9" y1="13" x2="15" y2="13" />
          <line x1="9" y1="17" x2="15" y2="17" />
          <line x1="9" y1="9" x2="10" y2="9" />
        </svg>
      )
    case 'lomba':
      return (
        <svg {...common}>
          <path d="M8 21h8" />
          <path d="M12 17v4" />
          <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" />
          <path d="M17 4h2a2 2 0 0 1 0 4h-2" />
          <path d="M7 4H5a2 2 0 0 0 0 4h2" />
        </svg>
      )
    case 'kurikulum':
      // Kalender + checklist — beda dari Rekap (tabel) dan Tugas (pensil)
      return (
        <svg {...common}>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <line x1="16" y1="2" x2="16" y2="6" />
          <line x1="8" y1="2" x2="8" y2="6" />
          <line x1="3" y1="10" x2="21" y2="10" />
          <path d="m9 16 2 2 4-4" />
        </svg>
      )
    case 'settings':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      )
    case 'quiz':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="10" />
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3" />
          <line x1="12" y1="17" x2="12.01" y2="17" />
        </svg>
      )
  }
}

export default function Layout() {
  const { user, profil, peran } = useAuth()
  const { periode, daftar: daftarPeriode, setPeriodeId, loading: periodeLoading } = usePeriode()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  /** Drawer mobile */
  const [sidebarOpen, setSidebarOpen] = useState(false)
  /** Desktop: hanya ikon */
  const [collapsed, setCollapsed] = useState(() => bacaCollapsedAwal(pathname))

  useEffect(() => {
    try {
      localStorage.setItem(LS_SIDEBAR, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }, [collapsed])

  async function keluar() {
    await logout()
    navigate('/masuk', { replace: true })
  }

  // Operasional → asesmen khusus → rekap → kurikulum (admin) → pengaturan
  const navItems = [
    ...NAV_UTAMA,
    ...(bolehAksesTkaStaf(user, profil) ? [NAV_TKA] : []),
    ...(bolehAksesUsStaf(user, profil) ? [NAV_US] : []),
    NAV_LOMBA,
    NAV_REKAP,
    ...(peran === 'admin' || profil?.role === 'admin' ? [NAV_KURIKULUM] : []),
    ...(adalahPemilikAi(user) ? [NAV_PENGATURAN] : []),
  ]

  const judulHalaman =
    pathname.includes('/soal/') ? 'Editor soal'
    : pathname.startsWith('/kelas/') ? 'Detail ruang kelas'
    : pathname.startsWith('/kelas') ? 'Ruang Kelas'
    : pathname.startsWith('/tugas/') ? 'Detail tugas'
    : pathname.startsWith('/tugas') ? 'Tugas'
    : pathname.startsWith('/rekap-nilai') ? 'Rekap Nilai'
    : pathname.startsWith('/admin/kurikulum') ? 'Kurikulum'
    : pathname.startsWith('/tka') ? 'TKA — Tes Kemampuan Akademik'
    : pathname.startsWith('/ujian-sekolah') ? 'Ujian Sekolah'
    : pathname.startsWith('/lomba') ? 'Lomba'
    : pathname.startsWith('/pengaturan') ? 'Pengaturan'
    : 'Beranda'

  return (
    <div className={`lms-app ${collapsed ? 'lms-app--nav-ciut' : ''}`}>
      {sidebarOpen && (
        <button
          type="button"
          className="lms-sidebar-backdrop"
          aria-label="Tutup menu"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={[
          'lms-sidebar',
          sidebarOpen ? 'lms-sidebar--open' : '',
          collapsed ? 'lms-sidebar--ciut' : '',
        ].filter(Boolean).join(' ')}
        aria-label="Navigasi utama"
      >
        <div className="lms-sidebar-brand">
          <img src="/logo-sdm.png" alt="" className="lms-sidebar-logo" />
          <div className="lms-sidebar-brand-teks min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-muh-900">LMS Sekolah</div>
            <div className="truncate text-[11px] text-muted">SDM 01 Kukusan</div>
          </div>
          <button
            type="button"
            className="lms-sidebar-toggle"
            aria-label={collapsed ? 'Perluas menu' : 'Ciutkan menu'}
            aria-pressed={collapsed}
            title={collapsed ? 'Perluas menu' : 'Ciutkan menu (ikon saja)'}
            onClick={() => setCollapsed((v) => !v)}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              {collapsed ? (
                <>
                  <polyline points="9 18 15 12 9 6" />
                </>
              ) : (
                <>
                  <polyline points="15 18 9 12 15 6" />
                </>
              )}
            </svg>
          </button>
        </div>

        <nav className="lms-sidebar-nav">
          <div className="lms-sidebar-section">Menu</div>
          {navItems.map((item) =>
            item.soon ? (
              <div
                key={item.label + item.to}
                className="lms-side-link lms-side-link--soon"
                title={`${item.label} (segera)`}
              >
                <span className="lms-side-icon">
                  <Icon name={item.icon} />
                </span>
                <span className="lms-side-label">{item.label}</span>
                <span className="lms-soon-pill">Soon</span>
              </div>
            ) : (
              <NavLink
                key={item.label + item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `lms-side-link ${isActive ? 'lms-side-link--active' : ''}`
                }
              >
                <span className="lms-side-icon">
                  <Icon name={item.icon} />
                </span>
                <span className="lms-side-label">{item.label}</span>
              </NavLink>
            ),
          )}
        </nav>

        <div className="lms-sidebar-footer">
          <div className="lms-sidebar-user" title={profil?.nama || undefined}>
            <div className="lms-avatar" aria-hidden>
              {(profil?.nama || '?').charAt(0).toUpperCase()}
            </div>
            <div className="lms-sidebar-user-teks min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-800">{profil?.nama}</div>
              <div className="truncate text-[11px] text-muted">
                {peran ? NAMA_PERAN[peran] : '—'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void keluar()}
            className="lms-btn-ghost w-full lms-sidebar-keluar"
            title="Keluar"
          >
            <span className="lms-sidebar-keluar-teks">Keluar</span>
            <span className="lms-sidebar-keluar-ikon" aria-hidden>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </span>
          </button>
        </div>
      </aside>

      <div className="lms-main">
        <header className="lms-topbar">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              className="lms-icon-btn lg:hidden"
              aria-label="Buka menu navigasi"
              onClick={() => setSidebarOpen(true)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <line x1="4" y1="6" x2="20" y2="6" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="18" x2="20" y2="18" />
              </svg>
            </button>
            <button
              type="button"
              className="lms-icon-btn hidden lg:inline-flex"
              aria-label={collapsed ? 'Perluas menu' : 'Ciutkan menu'}
              title={collapsed ? 'Perluas menu' : 'Ciutkan menu'}
              onClick={() => setCollapsed((v) => !v)}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <line x1="9" y1="3" x2="9" y2="21" />
              </svg>
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900 sm:text-lg">
                {judulHalaman}
              </h1>
              <p className="hidden truncate text-xs text-muted sm:block">
                SD Muhammadiyah 01 Kukusan
              </p>
            </div>
          </div>
          {/* Periode kerja — dipilih di login; bisa diganti di sini tanpa logout */}
          <div className="flex min-w-0 items-center gap-2">
            {periodeLoading ? (
              <span className="hidden text-xs text-muted sm:inline">Periode…</span>
            ) : daftarPeriode.length > 0 ? (
              <label className="flex min-w-0 items-center gap-1.5 text-xs text-slate-600">
                <span className="hidden shrink-0 font-medium text-slate-500 sm:inline">Periode</span>
                <select
                  className="max-w-[11rem] truncate rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-800 shadow-sm sm:max-w-[14rem]"
                  value={periode?.id ?? ''}
                  onChange={(e) => {
                    if (e.target.value) setPeriodeId(e.target.value)
                  }}
                  title="Periode kerja (tahun ajaran & semester)"
                  aria-label="Pilih periode kerja"
                >
                  {daftarPeriode.map((p) => (
                    <option key={p.id} value={p.id}>
                      {labelPeriode(p)}
                      {p.isDefault ? ' ★' : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : periode ? (
              <span className="truncate rounded-lg bg-indigo-50 px-2 py-1 text-xs font-semibold text-indigo-800">
                {labelPeriode(periode)}
              </span>
            ) : null}
          </div>
        </header>

        <div className="lms-content">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
