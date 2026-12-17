import { useMemo } from 'react'
import { GambarSoal } from './GambarSoal'
import { AudioOpsiPemutar } from './AudioOpsiPicker'
import RichView from './RichView'
import StimulusSoal from './StimulusSoal'
import { bersihHtml } from '../../lib/html'
import { teksDenganRumus, useKatexSiap } from '../../lib/matematika'
import type { HasilNilai } from '../../lib/penilaian'
import type { JawabanSoal, OpsiSoal, Soal } from '../../types/soal'
import { opsiAdalahKunciPg } from '../../types/soal'
import { NAMA_TIPE } from '../../types/soal'

/** Skrip Arab (auto dir=rtl bila opsi tanpa tag HTML). */
const RE_ARAB = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/
/** Ada tag HTML sederhana (span/strong/dll). */
const RE_TAG_HTML = /<\/?[a-z][a-z0-9]*\b[^>]*>/i

/** Pengacak deterministik (mulberry32) agar urutan stabil selama satu sesi pengerjaan. */
function acakStabil<T>(arr: T[], seed: string): T[] {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  let a = h >>> 0
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

type Props = {
  soal: Soal
  nomor: number
  jawaban: JawabanSoal | undefined
  onJawab: (j: JawabanSoal) => void
  /** Kunci acak (mis. id sesi) supaya urutan acak konsisten. */
  seed: string
  /** Tampilkan kunci & hasil (setelah diperiksa). */
  diperiksa?: boolean
  hasil?: HasilNilai
  /** Halaman pemanggil yang menampilkan stimulus/gambar sendiri (mis. TKA dua kolom). */
  tanpaStimulus?: boolean
}

const LABEL_STATUS: Record<string, string> = {
  benar: 'Benar',
  sebagian: 'Sebagian benar',
  salah: 'Belum tepat',
  kosong: 'Belum dijawab',
  manual: 'Dinilai guru',
}

/**
 * Teks opsi / pernyataan / pasangan.
 * - Bila berisi HTML (mis. `<span dir="rtl" lang="ar">…</span>`), dibersihkan
 *   dengan bersihHtml lalu dirender (ANTIREGRESI §Kuis.OpsiHtmlRtl).
 * - Bila teks polos berisi skrip Arab, otomatis `dir="rtl"` agar arah benar.
 * - Bila `rumus`, `$...$` dirender KaTeX.
 */
function TeksPolos({ teks, rumus }: { teks: string; rumus?: boolean }) {
  const siap = useKatexSiap(!!rumus)
  const punyaHtml = RE_TAG_HTML.test(teks)

  if (punyaHtml) {
    const bersih = bersihHtml(teks)
    if (!bersih) return null
    const isi = siap ? teksDenganRumus(bersih) : bersih
    return <span className="tampil-teks-kaya" dangerouslySetInnerHTML={{ __html: isi }} />
  }

  const rtl = RE_ARAB.test(teks)
  if (siap) {
    return (
      <span dir={rtl ? 'rtl' : undefined} lang={rtl ? 'ar' : undefined}
        dangerouslySetInnerHTML={{ __html: teksDenganRumus(teks) }} />
    )
  }
  return (
    <span dir={rtl ? 'rtl' : undefined} lang={rtl ? 'ar' : undefined}>{teks}</span>
  )
}

function KontenOpsi({ o, rumus }: { o: OpsiSoal; rumus?: boolean }) {
  return (
    <span className="tampil-opsi-isi">
      {o.teks && <TeksPolos teks={o.teks} rumus={rumus} />}
      {o.gambarId && <GambarSoal id={o.gambarId} className="soal-img--kecil" />}
      <AudioOpsiPemutar url={o.audioUrl} label="Audio pilihan" />
    </span>
  )
}

/** Tampilan soal seperti yang dilihat siswa. Dipakai pratinjau guru (2a) dan pengerjaan siswa (2b). */
export default function SoalTampil({ soal, nomor, jawaban, onJawab, seed, diperiksa = false, hasil, tanpaStimulus = false }: Props) {
  const opsiTampil = useMemo(() => {
    if (!soal || (soal.tipe !== 'pg' && soal.tipe !== 'pgk')) return []
    const opsi = (Array.isArray(soal.opsi) ? soal.opsi : []).filter(
      (o): o is OpsiSoal => !!o && typeof o === 'object' && typeof (o as OpsiSoal).id === 'string',
    )
    return soal.acakOpsi ? acakStabil(opsi, `${seed}:${soal.id || nomor}`) : opsi
  }, [soal, seed, nomor])

  const kananTampil = useMemo(() => {
    if (!soal || soal.tipe !== 'jodoh') return []
    const pasangan = (Array.isArray(soal.pasangan) ? soal.pasangan : []).filter(
      (p) => p && typeof p === 'object' && typeof (p as { id?: string }).id === 'string',
    )
    return acakStabil(pasangan, `${seed}:${soal.id || nomor}:k`)
  }, [soal, seed, nomor])

  const kosongAtauBukan = (v: unknown) => v === undefined

  // Guard: soal kosong/korup → jangan throw (white screen di HP)
  if (!soal || typeof soal !== 'object' || !soal.tipe) {
    return (
      <section className="tampil">
        <p className="text-sm text-amber-800 p-3">Soal tidak tersedia. Coba nomor lain.</p>
      </section>
    )
  }

  const labelTipe = NAMA_TIPE[soal.tipe as keyof typeof NAMA_TIPE] || String(soal.tipe)

  return (
    <section className={`tampil ${diperiksa && hasil ? `tampil--${hasil.status}` : ''}`}>
      <header className="tampil-kepala">
        <span className="tampil-no">{nomor}</span>
        <span className="tampil-tipe">{labelTipe}</span>
        <span className="tampil-poin">{soal.poin ?? 1} poin</span>
        {diperiksa && hasil && (
          <span className={`tampil-status tampil-status--${hasil.status}`}>
            {LABEL_STATUS[hasil.status]}
            {hasil.status !== 'manual' && hasil.status !== 'kosong' ? ` · ${hasil.skor}/${hasil.maks}` : ''}
          </span>
        )}
      </header>

      {!tanpaStimulus && <StimulusSoal soal={soal} />}
      <RichView html={soal.teks} className="tampil-teks" rumus={soal.rumus} />

      {(soal.tipe === 'pg' || soal.tipe === 'pgk') && (
        <ul className="tampil-opsi">
          {opsiTampil.map((o) => {
            // kunci boleh absen di klien (latihan mandiri / snapshot tanpa kunci). Jangan .includes pada undefined.
            const kunciPgk = Array.isArray((soal as { kunci?: unknown }).kunci)
              ? ((soal as { kunci: string[] }).kunci)
              : []
            const benar =
              soal.tipe === 'pg'
                ? opsiAdalahKunciPg((soal as { kunci?: unknown }).kunci, o.id)
                : kunciPgk.includes(o.id)
            const dipilih = soal.tipe === 'pg' ? jawaban === o.id : Array.isArray(jawaban) && jawaban.includes(o.id)
            const kelas = diperiksa
              ? benar ? 'tampil-opsi-item--benar' : dipilih ? 'tampil-opsi-item--salah' : ''
              : dipilih ? 'tampil-opsi-item--pilih' : ''
            return (
              <li key={o.id}>
                <label className={`tampil-opsi-item ${kelas}`}>
                  <input
                    type={soal.tipe === 'pg' ? 'radio' : 'checkbox'}
                    name={`j-${soal.id}`}
                    checked={dipilih}
                    disabled={diperiksa}
                    onChange={() => {
                      if (soal.tipe === 'pg') onJawab(o.id)
                      else {
                        const cur = Array.isArray(jawaban) ? jawaban : []
                        onJawab(cur.includes(o.id) ? cur.filter((x) => x !== o.id) : [...cur, o.id])
                      }
                    }}
                  />
                  <KontenOpsi o={o} rumus={soal.rumus} />
                  {diperiksa && benar && <span className="tampil-tanda" aria-label="Jawaban benar">✓</span>}
                </label>
              </li>
            )
          })}
        </ul>
      )}

      {soal.tipe === 'jodoh' && (
        <ul className="tampil-jodoh">
          {(Array.isArray(soal.pasangan) ? soal.pasangan : []).filter((p) => p && p.id).map((p) => {
            const j = (typeof jawaban === 'object' && jawaban && !Array.isArray(jawaban)
              ? (jawaban as Record<string, string>) : {})
            const pilih = j[p.id] ?? ''
            const benar = pilih === p.id
            return (
              <li key={p.id} className="tampil-jodoh-baris">
                <div className="tampil-jodoh-kiri">
                  {p.kiri && <span>{p.kiri}</span>}
                  {p.kiriGambarId && <GambarSoal id={p.kiriGambarId} className="soal-img--kecil" />}
                  <AudioOpsiPemutar url={p.kiriAudioUrl} label="Audio kiri" />
                </div>
                <div className="tampil-jodoh-kanan">
                  <select
                    className="soal-input"
                    value={pilih}
                    disabled={diperiksa}
                    aria-label={`Pasangan untuk ${p.kiri || `baris ${p.id}`}`}
                    onChange={(e) => onJawab({ ...j, [p.id]: e.target.value })}
                  >
                    <option value="">— pilih pasangan —</option>
                    {kananTampil.filter((k) => k && k.id).map((k) => (
                      <option key={k.id} value={k.id}>
                        {(k.kananAudioUrl ? '🔊 ' : '') + (k.kanan ?? '')}
                      </option>
                    ))}
                  </select>
                  {/* Audio sisi kanan pilihan siswa (bila pasangan yang dipilih punya audio). */}
                  {!!pilih && (
                    <AudioOpsiPemutar
                      url={kananTampil.find((k) => k.id === pilih)?.kananAudioUrl}
                      label="Audio pasangan dipilih"
                    />
                  )}
                </div>
                {diperiksa && (
                  <span className={benar ? 'tampil-kunci tampil-kunci--benar' : 'tampil-kunci tampil-kunci--salah'}>
                    {benar ? '✓' : `Kunci: ${p.kanan}`}
                    {!benar && <AudioOpsiPemutar url={p.kananAudioUrl} label="Audio kunci" />}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {soal.tipe === 'bs' && (
        <table className="tampil-bs">
          <thead>
            <tr><th>Pernyataan</th><th>{soal.labelBenar || 'Benar'}</th><th>{soal.labelSalah || 'Salah'}</th></tr>
          </thead>
          <tbody>
            {(Array.isArray(soal.pernyataan) ? soal.pernyataan : []).filter((p) => p && p.id).map((p) => {
              const j = (typeof jawaban === 'object' && jawaban && !Array.isArray(jawaban)
                ? (jawaban as Record<string, boolean>) : {})
              const v = j[p.id]
              const ok = diperiksa && v === p.benar
              const salah = diperiksa && !kosongAtauBukan(v) && v !== p.benar
              return (
                <tr key={p.id} className={ok ? 'tampil-bs--ok' : salah || (diperiksa && v === undefined) ? 'tampil-bs--no' : ''}>
                  <td>
                    <TeksPolos teks={p.teks} rumus={soal.rumus} />
                    {diperiksa && v !== p.benar && (
                      <span className="tampil-kunci tampil-kunci--salah">
                        {' '}Kunci: {p.benar ? soal.labelBenar || 'Benar' : soal.labelSalah || 'Salah'}
                      </span>
                    )}
                  </td>
                  <td><input type="radio" name={`bs-${soal.id}-${p.id}`} checked={v === true} disabled={diperiksa}
                    aria-label={soal.labelBenar || 'Benar'} onChange={() => onJawab({ ...j, [p.id]: true })} /></td>
                  <td><input type="radio" name={`bs-${soal.id}-${p.id}`} checked={v === false} disabled={diperiksa}
                    aria-label={soal.labelSalah || 'Salah'} onChange={() => onJawab({ ...j, [p.id]: false })} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      {soal.tipe === 'isian' && (
        <div>
          <input
            className="soal-input"
            placeholder="Ketik jawabanmu…"
            value={typeof jawaban === 'string' ? jawaban : ''}
            disabled={diperiksa}
            maxLength={200}
            onChange={(e) => onJawab(e.target.value)}
          />
          {diperiksa && hasil?.status !== 'benar' && (
            <p className="tampil-kunci tampil-kunci--salah">
              Kunci: {(Array.isArray(soal.kunci) ? soal.kunci : []).filter((k) => String(k).trim()).join(' / ')}
            </p>
          )}
        </div>
      )}

      {soal.tipe === 'uraian' && (
        <div>
          <textarea
            className="soal-input"
            rows={4}
            placeholder="Tulis jawabanmu…"
            value={typeof jawaban === 'string' ? jawaban : ''}
            disabled={diperiksa}
            maxLength={3000}
            onChange={(e) => onJawab(e.target.value)}
          />
          {diperiksa && soal.kunciJawaban && (
            <div className="tampil-pedoman">
              <strong>Pedoman guru:</strong>
              <RichView html={soal.kunciJawaban} />
            </div>
          )}
        </div>
      )}

      {diperiksa && soal.pembahasan && (
        <div className="tampil-bahas">
          <strong>Pembahasan</strong>
          <RichView html={soal.pembahasan} rumus={soal.rumus} />
        </div>
      )}
    </section>
  )
}
