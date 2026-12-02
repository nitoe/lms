/**
 * Dialog guru mengunggah bukti pengumpulan atas nama siswa
 * (gadget tidak tersedia / terkendala). ANTIREGRESI §Tugas.GuruUnggahKumpul.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { adaBukti, rapikanBuktiList } from '../lib/buktiTugas'
import {
  kirimPengumpulan,
  siapkanFoto,
  type PengumpulanDok,
} from '../lib/pengumpulan'
import { muatSiswaKelas, type SiswaDasar } from '../lib/siswaAuth'
import type { TugasLms } from '../types/tugas'
import { auth } from '../lib/firebase'

type Props = {
  tugas: TugasLms
  /** Pengumpulan yang sudah ada (untuk tandai siswa yang sudah kumpul). */
  sudahKumpul: PengumpulanDok[]
  onSelesai: (dok: PengumpulanDok) => void
  onBatal: () => void
}

export default function GuruUnggahKumpulDialog({
  tugas,
  sudahKumpul,
  onSelesai,
  onBatal,
}: Props) {
  const { profil } = useAuth()
  const [roster, setRoster] = useState<SiswaDasar[] | null>(null)
  const [galatRoster, setGalatRoster] = useState('')
  const [siswaId, setSiswaId] = useState('')
  const [catatan, setCatatan] = useState('Diunggah guru (siswa terkendala gadget).')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [galat, setGalat] = useState('')
  const [progres, setProgres] = useState('')
  const fileRef = useRef<HTMLInputElement | null>(null)

  const kelasList = useMemo(() => {
    const utama = String(tugas.kelas || '').toUpperCase()
    const lain = (tugas.kelasList || []).map((k) => String(k).toUpperCase())
    return [...new Set([utama, ...lain].filter(Boolean))]
  }, [tugas.kelas, tugas.kelasList])

  const sudahSet = useMemo(
    () => new Set(sudahKumpul.map((d) => d.siswaId)),
    [sudahKumpul],
  )

  useEffect(() => {
    let batal = false
    ;(async () => {
      setGalatRoster('')
      try {
        const semua: SiswaDasar[] = []
        for (const k of kelasList) {
          const s = await muatSiswaKelas(k)
          semua.push(...s)
        }
        // unik by id
        const map = new Map<string, SiswaDasar>()
        for (const s of semua) map.set(s.id, s)
        const list = [...map.values()].sort((a, b) =>
          (a.nama || '').localeCompare(b.nama || '', 'id'),
        )
        if (!batal) setRoster(list)
      } catch (e) {
        if (!batal) {
          setGalatRoster(e instanceof Error ? e.message : 'Gagal memuat roster siswa.')
          setRoster([])
        }
      }
    })()
    return () => {
      batal = true
    }
  }, [kelasList])

  const siswaTerpilih = roster?.find((s) => s.id === siswaId) || null
  const sudahAda = siswaId ? sudahSet.has(siswaId) : false
  const adaKumpul = sudahKumpul.find((d) => d.siswaId === siswaId) || null

  const buktiLabels = useMemo(() => {
    if (!adaBukti(tugas)) return [] as string[]
    return rapikanBuktiList(tugas.buktiList).map((b) => b.label)
  }, [tugas])

  const onPilihFile = useCallback((list: FileList | null) => {
    if (!list?.length) return
    const gambar = [...list].filter((f) => f.type.startsWith('image/'))
    setFiles((prev) => [...prev, ...gambar].slice(0, 10))
    if (fileRef.current) fileRef.current.value = ''
  }, [])

  const kirim = async () => {
    setGalat('')
    if (!siswaTerpilih) {
      setGalat('Pilih siswa terlebih dahulu.')
      return
    }
    if (files.length === 0) {
      setGalat('Pilih minimal satu foto bukti.')
      return
    }
    const uid = auth.currentUser?.uid
    if (!uid) {
      setGalat('Sesi guru tidak valid. Muat ulang halaman.')
      return
    }
    setBusy(true)
    setProgres('Menyiapkan foto…')
    try {
      const dataUrls: string[] = []
      for (let i = 0; i < files.length; i++) {
        setProgres(`Mengompres foto ${i + 1}/${files.length}…`)
        dataUrls.push(await siapkanFoto(files[i]))
      }

      let foto: string[] | undefined
      let fotoSlot: Record<number, string> | undefined
      let buktiSlots: Record<string, number[]> | undefined

      if (adaBukti(tugas)) {
        const daftar = rapikanBuktiList(tugas.buktiList)
        fotoSlot = {}
        buktiSlots = {}
        // Foto berurutan mengisi slot bukti (satu foto per bukti; sisa foto ke slot berikutnya)
        let idx = 0
        for (const b of daftar) {
          if (idx >= dataUrls.length) break
          fotoSlot[b.slot] = dataUrls[idx]
          buktiSlots[b.id] = [b.slot]
          idx++
        }
        // Sisa foto ke slot kosong 1..10
        for (let s = 1; s <= 10 && idx < dataUrls.length; s++) {
          if (fotoSlot[s]) continue
          fotoSlot[s] = dataUrls[idx]
          idx++
        }
      } else {
        foto = dataUrls
      }

      setProgres('Mengunggah…')
      const kelasSiswa = String(siswaTerpilih.kelas || tugas.kelas).toUpperCase()
      const dok = await kirimPengumpulan({
        tugas,
        siswaId: siswaTerpilih.id,
        siswaNama: siswaTerpilih.nama || siswaTerpilih.id,
        kelas: kelasSiswa,
        foto,
        fotoSlot,
        buktiSlots,
        catatan: catatan.trim().slice(0, 500),
        ada: adaKumpul,
        olehGuru: {
          uid,
          nama: profil?.nama || '',
        },
      })
      onSelesai(dok)
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Gagal mengunggah pengumpulan.')
    } finally {
      setBusy(false)
      setProgres('')
    }
  }

  return (
    <div className="tg-dialog-latar" role="presentation" onClick={() => !busy && onBatal()}>
      <div
        className="tg-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guru-unggah-judul"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(32rem, 100%)' }}
      >
        <h3 id="guru-unggah-judul" className="tg-dialog-judul">
          Unggah bukti untuk siswa
        </h3>
        <p className="tg-dialog-teks">
          Untuk siswa yang tidak bisa mengirim dari gadget sendiri. Foto disimpan sebagai pengumpulan
          siswa (ditandai «Diunggah guru»). Bila nilai sudah diisi, reset pengumpulan dulu.
        </p>

        {galatRoster && <p className="tg-pesan tg-pesan--error">{galatRoster}</p>}

        <label className="td-field" style={{ display: 'block', marginBottom: '0.75rem' }}>
          <span className="td-label">Siswa</span>
          <select
            className="td-input"
            value={siswaId}
            disabled={busy || !roster}
            onChange={(e) => setSiswaId(e.target.value)}
          >
            <option value="">{roster ? '— Pilih siswa —' : 'Memuat roster…'}</option>
            {(roster || []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.nama}
                {s.kelas ? ` (${s.kelas})` : ''}
                {sudahSet.has(s.id) ? ' · sudah kumpul' : ''}
              </option>
            ))}
          </select>
        </label>

        {sudahAda && (
          <p className="tg-pesan tg-pesan--info">
            Siswa ini sudah punya pengumpulan. Mengunggah akan <strong>mengganti</strong> foto yang
            ada (bukan menambah di sampingnya).
          </p>
        )}

        {buktiLabels.length > 0 && (
          <p className="td-hint" style={{ marginBottom: '0.65rem' }}>
            Bukti berlabel ({buktiLabels.length}): foto diurutkan mengisi «{buktiLabels.slice(0, 3).join('», «')}
            {buktiLabels.length > 3 ? '»…' : '»'}. Siapkan foto sesuai urutan bukti.
          </p>
        )}

        <div style={{ marginBottom: '0.75rem' }}>
          <span className="td-label">Foto bukti</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.35rem' }}>
            <button
              type="button"
              className="tg-btn"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              Pilih foto…
            </button>
            {files.length > 0 && (
              <button
                type="button"
                className="tg-btn"
                disabled={busy}
                onClick={() => setFiles([])}
              >
                Hapus semua ({files.length})
              </button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => onPilihFile(e.target.files)}
          />
          {files.length > 0 && (
            <ul style={{ margin: '0.5rem 0 0', paddingLeft: '1.2rem', fontSize: '0.82rem' }}>
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`}>
                  {i + 1}. {f.name}{' '}
                  <button
                    type="button"
                    className="tg-btn tg-btn--ikon"
                    style={{ fontSize: '0.7rem', padding: '0.1rem 0.35rem' }}
                    disabled={busy}
                    onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <label className="td-field" style={{ display: 'block', marginBottom: '0.75rem' }}>
          <span className="td-label">Catatan (opsional)</span>
          <textarea
            className="td-input"
            rows={2}
            maxLength={500}
            value={catatan}
            disabled={busy}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Mis. Foto dari buku siswa, dikumpulkan di kelas"
          />
        </label>

        {tugas.modeKelompok && (
          <p className="tg-pesan tg-pesan--info">
            Tugas kelompok: unggah atas nama <strong>ketua</strong> agar status «terkumpul» terbaca
            untuk seluruh anggota.
          </p>
        )}

        {galat && <p className="tg-pesan tg-pesan--error">{galat}</p>}
        {progres && <p className="td-hint">{progres}</p>}

        <div
          className="tg-dialog-aksi"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '1rem' }}
        >
          <button
            type="button"
            className="tg-btn tg-btn--utama"
            disabled={busy || !siswaId || files.length === 0}
            onClick={() => void kirim()}
          >
            {busy ? 'Mengunggah…' : sudahAda ? 'Ganti bukti' : 'Unggah bukti'}
          </button>
          <button type="button" className="tg-btn" disabled={busy} onClick={onBatal}>
            Batal
          </button>
        </div>
      </div>
    </div>
  )
}
