import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

/**
 * Panel gambar mengambang (bukan overlay gelap full-screen).
 * - Tombol tutup jelas + Esc
 * - Geser header; resize tepi/pojok; posisi & ukuran diingat di sessionStorage
 * - Zoom ± / roda mouse; gambar menyesuaikan ukuran panel
 * Tidak menyentuh state jawaban / progress kuis.
 */

const POS_KEY = 'lms_gambar_panel_pos_v1'
const SIZE_KEY = 'lms_gambar_panel_size_v1'
const MIN_Z = 1
const MAX_Z = 5
const STEP = 0.35
const MIN_W = 220
const MIN_H = 180

type Pt = { x: number; y: number }
type Size = { w: number; h: number }
type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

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

function bacaUkuran(): Size | null {
  try {
    const raw = sessionStorage.getItem(SIZE_KEY)
    if (!raw) return null
    const s = JSON.parse(raw) as Size
    if (typeof s?.w === 'number' && typeof s?.h === 'number') return s
  } catch {
    /* ignore */
  }
  return null
}

function simpanUkuran(s: Size) {
  try {
    sessionStorage.setItem(SIZE_KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
}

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
  return { x: 12, y: Math.min(72, Math.max(8, window.innerHeight * 0.08)) }
}

function ukuranAwal(): Size {
  const saved = bacaUkuran()
  const maxW = Math.max(MIN_W, window.innerWidth - 24)
  const maxH = Math.max(MIN_H, window.innerHeight - 24)
  if (saved) {
    return {
      w: Math.min(maxW, Math.max(MIN_W, saved.w)),
      h: Math.min(maxH, Math.max(MIN_H, saved.h)),
    }
  }
  return {
    w: Math.min(maxW, Math.max(MIN_W, Math.round(Math.min(28 * 16, window.innerWidth * 0.42)))),
    h: Math.min(maxH, Math.max(MIN_H, Math.round(Math.min(window.innerHeight * 0.62, 28 * 16)))),
  }
}

export default function GambarPanelZoom({ src, alt = '', onTutup }: Props) {
  const [pos, setPos] = useState<Pt>(() => posisiAwal())
  const [size, setSize] = useState<Size>(() => ukuranAwal())
  const [scale, setScale] = useState(1)
  const scaleRef = useRef(1)
  const posRef = useRef(pos)
  const sizeRef = useRef(size)
  posRef.current = pos
  sizeRef.current = size

  const drag = useRef<{ ox: number; oy: number; sx: number; sy: number } | null>(null)
  const resize = useRef<{
    edge: Edge
    ox: number
    oy: number
    x: number
    y: number
    w: number
    h: number
  } | null>(null)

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
    const next = {
      x: Math.max(0, drag.current.sx + (e.clientX - drag.current.ox)),
      y: Math.max(0, drag.current.sy + (e.clientY - drag.current.oy)),
    }
    posRef.current = next
    setPos(next)
  }

  function akhirGeser() {
    if (!drag.current) return
    drag.current = null
    simpanPosisi(posRef.current)
  }

  function mulaiResize(edge: Edge, e: React.PointerEvent) {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    resize.current = {
      edge,
      ox: e.clientX,
      oy: e.clientY,
      x: posRef.current.x,
      y: posRef.current.y,
      w: sizeRef.current.w,
      h: sizeRef.current.h,
    }
    ;(e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId)
  }

  function selamaResize(e: React.PointerEvent) {
    const r = resize.current
    if (!r) return
    const dx = e.clientX - r.ox
    const dy = e.clientY - r.oy
    let { x, y, w, h } = r
    const maxW = window.innerWidth - 8
    const maxH = window.innerHeight - 8

    if (r.edge.includes('e')) w = r.w + dx
    if (r.edge.includes('s')) h = r.h + dy
    if (r.edge.includes('w')) {
      w = r.w - dx
      x = r.x + dx
    }
    if (r.edge.includes('n')) {
      h = r.h - dy
      y = r.y + dy
    }

    // Batas minimum: jika w/h terlalu kecil, kunci sisi yang digeser
    if (w < MIN_W) {
      if (r.edge.includes('w')) x = r.x + r.w - MIN_W
      w = MIN_W
    }
    if (h < MIN_H) {
      if (r.edge.includes('n')) y = r.y + r.h - MIN_H
      h = MIN_H
    }
    w = Math.min(w, maxW)
    h = Math.min(h, maxH)
    x = Math.max(0, Math.min(x, window.innerWidth - MIN_W))
    y = Math.max(0, Math.min(y, window.innerHeight - MIN_H))

    const nextPos = { x, y }
    const nextSize = { w: Math.round(w), h: Math.round(h) }
    posRef.current = nextPos
    sizeRef.current = nextSize
    setPos(nextPos)
    setSize(nextSize)
  }

  function akhirResize() {
    if (!resize.current) return
    resize.current = null
    simpanPosisi(posRef.current)
    simpanUkuran(sizeRef.current)
  }

  function onWheel(e: React.WheelEvent) {
    e.preventDefault()
    const delta = e.deltaY > 0 ? -STEP : STEP
    setScaleBoth(scaleRef.current + delta)
  }

  const handles: { edge: Edge; cls: string }[] = [
    { edge: 'n', cls: 'gambar-panel-rs gambar-panel-rs--n' },
    { edge: 's', cls: 'gambar-panel-rs gambar-panel-rs--s' },
    { edge: 'e', cls: 'gambar-panel-rs gambar-panel-rs--e' },
    { edge: 'w', cls: 'gambar-panel-rs gambar-panel-rs--w' },
    { edge: 'ne', cls: 'gambar-panel-rs gambar-panel-rs--ne' },
    { edge: 'nw', cls: 'gambar-panel-rs gambar-panel-rs--nw' },
    { edge: 'se', cls: 'gambar-panel-rs gambar-panel-rs--se' },
    { edge: 'sw', cls: 'gambar-panel-rs gambar-panel-rs--sw' },
  ]

  const node = (
    <div
      className="gambar-panel"
      role="dialog"
      aria-modal="false"
      aria-label="Pratinjau gambar soal"
      style={{ left: pos.x, top: pos.y, width: size.w, height: size.h }}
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
      <p className="gambar-panel-hint">
        Seret pojok/tepi untuk ubah ukuran · gulir zoom · geser bilah atas · soal tetap bisa dijawab
      </p>
      {handles.map((h) => (
        <div
          key={h.edge}
          className={h.cls}
          onPointerDown={(e) => mulaiResize(h.edge, e)}
          onPointerMove={selamaResize}
          onPointerUp={akhirResize}
          onPointerCancel={akhirResize}
          aria-hidden
        />
      ))}
    </div>
  )

  return createPortal(node, document.body)
}
