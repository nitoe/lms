import { useRef, useState } from 'react'
import { bolehGenerateMateriAi, generateDanSimpanIlustrasiMateri } from '../../lib/generateMateriAi'
import { unggahSampulKartu } from '../../lib/materi'
import { auth } from '../../lib/firebase'

type Props = {
  open: boolean
  judul: string
  konteks: string
  kelas: string
  mapel: string
  urlSaatIni?: string | null
  busy?: boolean
  onTutup: () => void
  onSimpan: (url: string | null) => Promise<void>
}

export default function SampulKartuDialog({
  open,
  judul,
  konteks,
  kelas,
  mapel,
  urlSaatIni,
  busy: busyLuar,
  onTutup,
  onSimpan,
}: Props) {
  const bolehAi = bolehGenerateMateriAi(auth.currentUser?.uid)
  const [url, setUrl] = useState(urlSaatIni || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  if (!open) return null

  const disabled = busy || !!busyLuar

  async function pakaiFile(file: File) {
    setBusy(true)
    setError('')
    try {
      const { url: u } = await unggahSampulKartu(kelas, file)
      setUrl(u)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal unggah gambar.')
    } finally {
      setBusy(false)
    }
  }

  async function generateAi() {
    setBusy(true)
    setError('')
    try {
      const petunjuk =
        `Ilustrasi dekoratif lembut untuk latar kartu materi SD Muhammadiyah (sekolah Islam Indonesia). ` +
        `Tema pelajaran: ${konteks}. ` +
        `Jika ada tokoh anak/siswa: seragam sekolah Islam — atasan kemeja putih lengan panjang ` +
        `(boleh jilbab putih/lembut untuk siswi), bawahan biru tua (celana/rok), rapi dan sopan. ` +
        `JANGAN memakai seragam sekolah negeri (mis. pramuka, PDH abu, dasi merah, rok kotak-kotak negeri). ` +
        `Gaya: pastel, ramah anak, ilustrasi buku anak (bukan foto realistis), tanpa teks tertulis, tanpa logo. ` +
        `Komposisi: sisi kanan lebih ramai visual; sisi kiri lebih polos agar bisa difade transparan ke warna solid kartu.`
      const { url: u } = await generateDanSimpanIlustrasiMateri({
        kelas,
        mapel,
        petunjukGambar: petunjuk,
        konteksHalaman: konteks,
        caption: judul,
      })
      setUrl(u)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal generate gambar AI.')
    } finally {
      setBusy(false)
    }
  }

  async function simpan() {
    setBusy(true)
    setError('')
    try {
      const u = url.trim()
      if (u && !/^https?:\/\//i.test(u) && !u.startsWith('data:')) {
        throw new Error('URL harus diawali https://')
      }
      await onSimpan(u || null)
      onTutup()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menyimpan sampul.')
    } finally {
      setBusy(false)
    }
  }

  async function hapus() {
    setBusy(true)
    setError('')
    try {
      await onSimpan(null)
      setUrl('')
      onTutup()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal menghapus sampul.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="materi-sampul-overlay" role="dialog" aria-modal="true" aria-label="Atur sampul kartu">
      <div className="materi-sampul-dialog">
        <div className="materi-sampul-head">
          <h3 className="materi-sampul-judul">Sampul kartu</h3>
          <button type="button" className="lms-btn-ghost" onClick={onTutup} disabled={disabled}>
            Tutup
          </button>
        </div>
        <p className="materi-sampul-sub">
          Gambar latar untuk <strong>{judul}</strong>. Akan difade di sisi kiri agar menyatu dengan warna kartu.
          {bolehAi
            ? ' Anda dapat generate dengan AI, unggah, atau tempel tautan.'
            : ' Unggah file atau tempel tautan gambar (https).'}
        </p>

        {url ? (
          <div
            className="materi-sampul-pratinjau"
            style={{ backgroundImage: `url(${url})` }}
            aria-label="Pratinjau sampul"
          />
        ) : (
          <div className="materi-sampul-pratinjau materi-sampul-pratinjau--kosong">Belum ada gambar</div>
        )}

        <label className="materi-field materi-field--full">
          URL gambar (https)
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://…"
            disabled={disabled}
          />
        </label>

        <div className="materi-sampul-aksi">
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void pakaiFile(f)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="lms-btn-secondary"
            disabled={disabled}
            onClick={() => fileRef.current?.click()}
          >
            Unggah gambar
          </button>
          {bolehAi && (
            <button type="button" className="lms-btn-primary" disabled={disabled} onClick={() => void generateAi()}>
              {busy ? 'AI bekerja…' : 'Generate AI'}
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</div>
        )}

        <div className="materi-sampul-footer">
          {urlSaatIni || url ? (
            <button type="button" className="materi-btn-danger" disabled={disabled} onClick={() => void hapus()}>
              Hapus sampul
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="lms-btn-primary" disabled={disabled} onClick={() => void simpan()}>
            {disabled ? 'Menyimpan…' : 'Pakai sampul'}
          </button>
        </div>
        {!bolehAi && (
          <p className="materi-sampul-hint">
            Generate AI tersedia untuk akun khusus. Unggah atau tempel tautan tetap bisa dipakai semua guru.
          </p>
        )}
      </div>
    </div>
  )
}
