import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Panel gambar mengambang (bukan overlay gelap full-screen).
 * - Tombol tutup jelas + Esc
 * - Bisa digeser (header); posisi diingat di sessionStorage
 * - Zoom ± / roda mouse; default di kiri viewport agar kolom soal tetap terlihat (TKA)
 * Tidak menyentuh state jawaban / progress kuis.
 */

const POS_KEY = 'lms_gambar_panel_pos_v1'
const MIN_Z = 1
const MAX_Z = 5
const STEP = 0.35

type Pt = { x: number; y: number }

type Props = {
  src: string
  alt?: string
  onTutup: () => void
}

function bacaPosisi(): Pt | null {
  try {
    const raw = sessionStorage.getItem(POS_KEY)
    if (!raw) return null
    const p = JSON.parse(raw) as Pt
    if (typeof p?.x === 'number' && typeof p?.y === 'number') return p
  } catch {
    /* ignore */
  }
  return null
}

function simpanPosisi(p: Pt) {
  try {
    sessionStorage.setItem(POS_KEY, JSON.stringify(p))
  } catch {
    /* ignore */
  }
}

/** Posisi awal: kiri atas (di area nav/stimulus TKA), tidak menutupi kolom soal kanan. */
function posisiAwal(): Pt {
  const saved = bacaPosisi()
  if (saved) {
    const maxX = Math.max(8, window.innerWidth - 120)
    const maxY = Math.max(8, window.innerHeight - 80)
    return {
      x: Math.min(maxX, Math.max(8, saved.x)),
      y: Math.min(maxY, Math.max(8, saved.y)),
    }
  }
  // ~ kiri, di bawah header app; lebar panel ~ min(28rem, 46vw)
  return { x: 12, y: Math.min(72, Math.max(8, window.innerHeight * 0.08)) }
}

export default function GambarPanelZoom({ src, alt = '', onTutup }: Props) {
  const [pos, setPos] = useState<Pt>(() => posisiAwal())
  const [scale, setScale] = useState(1)
  const scaleRef = useRef(1)
  const posRef = useRef(pos)
  posRef.current = pos

  const drag = useRef<{ ox: number; oy: number; sx: number; sy: number } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)

  const setScaleBoth = useCallback((s: number) => {
    const v = Math.min(MAX_Z, Math.max(MIN_Z, Math.round(s * 100) / 100))
    scaleRef.current = v
    setScale(v)
  }, [])

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        onTutup()
      }
      if (e.key === '+' || e.key === '=') setScaleBoth(scaleRef.current + STEP)
      if (e.key === '-') setScaleBoth(scaleRef.current - STEP)
      if (e.key === '0') setScaleBoth(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onTutup, setScaleBoth])

  function mulaiGeser(e: React.PointerEvent) {
    if (e.button !== 0) return
    const t = e.target as HTMLElement
    // Jangan mulai drag dari tombol kontrol
    if (t.closest('button')) return
    drag.current = {
      ox: e.clientX,
      oy: e.clientY,
      sx: posRef.current.x,
      sy: posRef.current.y,
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }

  function geser(e: React.PointerEvent) {
    if (!drag.current) return
    const dx = e.clientX - drag.current.ox
    const dy = e.clientY - drag.current.oy
    const next = {
      x: Math.max(0, drag.current.sx + dx),
      y: Math.max(0, drag.current.sy + dy),
    }
    posRef.current = next
    setPos(next)
  }

  function akhirGeser() {
    if (!drag.current) return
    drag.current = null
    simpanPosisi(posRef.current)
  }

  function onWheel(e: React.WheelEvent) {
    e.preventDefault()
    const delta = e.deltaY > 0 ? -STEP : STEP
    setScaleBoth(scaleRef.current + delta)
  }

  const node = (
    <div
      ref={panelRef}
      className="gambar-panel"
      role="dialog"
      aria-modal="false"
      aria-label="Pratinjau gambar soal"
      style={{ left: pos.x, top: pos.y }}
    >
      <header
        className="gambar-panel-kepala"
        onPointerDown={mulaiGeser}
        onPointerMove={geser}
        onPointerUp={akhirGeser}
        onPointerCancel={akhirGeser}
      >
        <span className="gambar-panel-judul" title="Geser untuk memindahkan panel">
          Gambar soal · geser di sini
        </span>
        <div className="gambar-panel-aksi">
          <button
            type="button"
            className="gambar-panel-btn"
            onClick={() => setScaleBoth(scaleRef.current - STEP)}
            disabled={scale <= MIN_Z}
            aria-label="Perkecil gambar"
          >
            −
          </button>
          <button
            type="button"
            className="gambar-panel-btn"
            onClick={() => setScaleBoth(1)}
            aria-label="Ukuran semula"
            title="Reset zoom"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="gambar-panel-btn"
            onClick={() => setScaleBoth(scaleRef.current + STEP)}
            disabled={scale >= MAX_Z}
            aria-label="Perbesar gambar"
          >
            +
          </button>
          <button type="button" className="gambar-panel-tutup" onClick={onTutup} aria-label="Tutup gambar">
            Tutup
          </button>
        </div>
      </header>
      <div className="gambar-panel-badan" onWheel={onWheel}>
        <img
          src={src}
          alt={alt || 'Gambar soal diperbesar'}
          className="gambar-panel-img"
          style={{ transform: `scale(${scale})` }}
          draggable={false}
        />
      </div>
      <p className="gambar-panel-hint">Gulir untuk zoom · geser bilah atas untuk pindah · soal tetap bisa dijawab</p>
    </div>
  )

  return createPortal(node, document.body)
}
