import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'

/** Satu halaman; digambar hanya saat dekat layar agar hemat memori HP. */
function Halaman({ doc, no }: { doc: PDFDocumentProxy; no: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const io = new IntersectionObserver(
      async ([e]) => {
        if (!e.isIntersecting) {
          c.width = c.height = 0
          return
        }
        const page = await doc.getPage(no)
        const lebar = c.clientWidth * Math.min(window.devicePixelRatio || 1, 2)
        const vp = page.getViewport({ scale: lebar / page.getViewport({ scale: 1 }).width })
        c.width = vp.width
        c.height = vp.height
        c.style.aspectRatio = `${vp.width} / ${vp.height}`
        page.render({ canvasContext: c.getContext('2d')!, viewport: vp }).promise.catch(() => {})
      },
      { rootMargin: '400px' },
    )
    io.observe(c)
    return () => io.disconnect()
  }, [doc, no])
  return <canvas ref={ref} className="pdfb-hal" aria-label={`Halaman ${no}`} />
}

/** Pembaca PDF di dalam aplikasi: tanpa tombol unduh/cetak. */
export default function PdfBaca({ url, judul, onTutup }: { url: string; judul: string; onTutup: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [gagal, setGagal] = useState(false)
  useEffect(() => {
    let batal = false
    let tutup: (() => void) | undefined
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
        const tugas = pdfjs.getDocument({ url })
        tutup = () => void tugas.destroy()
        const d = await tugas.promise
        if (!batal) setDoc(d)
      } catch {
        if (!batal) setGagal(true)
      }
    })()
    return () => {
      batal = true
      tutup?.()
    }
  }, [url])
  return (
    <div className="pdfb" onContextMenu={(e) => e.preventDefault()}>
      <header className="pdfb-bar">
        <button type="button" onClick={onTutup}>← Kembali</button>
        <strong>{judul}</strong>
        {doc && <span>{doc.numPages} hlm</span>}
      </header>
      {gagal ? (
        <p className="lms-empty">Materi belum bisa dibuka. Periksa internet atau beri tahu gurumu.</p>
      ) : !doc ? (
        <p className="lms-empty">Memuat materi…</p>
      ) : (
        Array.from({ length: doc.numPages }, (_, i) => <Halaman key={i} doc={doc} no={i + 1} />)
      )}
    </div>
  )
}
