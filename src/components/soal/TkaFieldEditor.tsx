import { useEffect, useId, useState } from 'react'
import StimulusSoal from './StimulusSoal'
import { auth } from '../../lib/firebase'
import { bolehAnalisisKuisAi } from '../../lib/analisisKuisAi'
import { adalahMapelTka, materiTkaUntuk } from '../../lib/tkaAkses'
import type { Soal, DomainTka } from '../../types/soal'
import { normalisasiDomainTka, URUTAN_DOMAIN_TKA, NAMA_DOMAIN_TKA, DESKRIPSI_DOMAIN_TKA } from '../../types/soal'

/**
 * Editor bahan bacaan/rumus/label B-S tampil untuk SEMUA mapel (bukan hanya TKA) — soal mata pelajaran
 * memakai mekanisme yang sama dengan TKA (ANTIREGRESI §Soal.MapelSeperti TKA). Pada mapel biasa bagian ini
 * berupa panel lipat; materi tetap dan domain penilaian tetap khusus TKA.
 */
export function perluEditorTka(soal: Soal, mapel?: string): boolean {
  return !!mapel || adalahMapelTka(mapel) || !!soal.stimulus || !!soal.rumus || !!soal.tipeMateri
}

/**
 * Bahan bacaan (stimulus), materi, rumus, dan label kolom Benar/Salah kustom untuk soal TKA.
 * Stimulus disimpan apa adanya (teks biasa atau HTML) dan dibersihkan saat ditampilkan
 * (bersihHtmlStimulus) — textarea dipakai, bukan RichEditor, agar tabel tidak hilang saat disunting.
 *
 * Materi memakai daftar tetap per mapel (ANTIREGRESI §85), bukan TP.
 */
export default function TkaFieldEditor({
  soal,
  mapel,
  paketMateri,
  onChange,
}: {
  soal: Soal
  mapel?: string
  /** Jika diisi, materi dikunci dari paket (ANTIREGRESI §86). */
  paketMateri?: string
  onChange: (s: Soal) => void
}) {
  const idMateri = useId()
  const tka = adalahMapelTka(mapel)
  const saran = materiTkaUntuk(mapel)
  const materiTerkunci = !!paketMateri
  // Mapel biasa: panel lipat, terbuka otomatis bila soal sudah punya bacaan/rumus/label.
  const [terbuka, setTerbuka] = useState(
    () =>
      !!soal.stimulus?.trim() || !!soal.rumus || (soal.tipe === 'bs' && (!!soal.labelBenar || !!soal.labelSalah)),
  )
  // Materi tetap hanya untuk TKA; mapel biasa memakai TP (kecuali soal lama sudah bermateri).
  const tampilMateri = tka || !!soal.tipeMateri
  const set = (patch: Partial<Soal>) => onChange({ ...soal, ...patch } as Soal)

  // Samakan materi soal dengan paket bila paket sudah menetapkan materi.
  useEffect(() => {
    if (paketMateri && soal.tipeMateri !== paketMateri) {
      onChange({ ...soal, tipeMateri: paketMateri } as Soal)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paketMateri, soal.id])

  // Soal baru di ruang TKA: rumus aktif secara bawaan (soal hasil migrasi sudah true).
  useEffect(() => {
    if (tka && soal.rumus === undefined) onChange({ ...soal, rumus: true } as Soal)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tka, soal.id])

  const kepala = (
    <div className="soal-blok-kepala">
      <h4 className="soal-blok-judul">{tka ? 'Bahan bacaan & pengaturan TKA' : 'Bahan bacaan, rumus & format lanjutan'}</h4>
      <span className="soal-sekat" />
      <span className="tka-editor-bantu">Opsional</span>
    </div>
  )

  const isi = (
    <>

      <label className="tka-editor-kolom">
        <span>Bahan bacaan / stimulus</span>
        <textarea
          className="soal-input tka-editor-area"
          rows={6}
          value={soal.stimulus ?? ''}
          placeholder="Tempel teks bacaan, data, atau tabel di sini…"
          onChange={(e) => set({ stimulus: e.target.value || undefined })}
        />
        <small className="tka-editor-bantu">
          Teks biasa boleh (Enter dua kali = paragraf baru) atau HTML sederhana: &lt;p&gt;, &lt;b&gt;, &lt;table&gt;.
          Rumus: <code>$x^2$</code> (sebaris) atau <code>$$…$$</code> (blok).
        </small>
      </label>

      {!!soal.stimulus?.trim() && (
        <div className="tka-editor-kolom">
          <span>Pratinjau bacaan</span>
          <StimulusSoal soal={soal} />
        </div>
      )}

      <div className="tka-editor-baris">
        {tampilMateri && (
        <label className="tka-editor-kolom">
          <span>Materi</span>
          {saran.length > 0 ? (
            <select
              className="soal-input"
              value={soal.tipeMateri ?? ''}
              disabled={materiTerkunci}
              title={materiTerkunci ? 'Materi dikunci dari paket bank soal' : undefined}
              onChange={(e) => set({ tipeMateri: e.target.value.trim() ? e.target.value : undefined })}
            >
              <option value="">— pilih materi —</option>
              {saran.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
              {/* Pertahankan nilai lama yang tidak ada di daftar (hasil migrasi). */}
              {soal.tipeMateri && !saran.includes(soal.tipeMateri) && (
                <option value={soal.tipeMateri}>{soal.tipeMateri} (lama)</option>
              )}
            </select>
          ) : (
            <input
              className="soal-input"
              list={idMateri}
              maxLength={80}
              value={soal.tipeMateri ?? ''}
              placeholder="mis. Bilangan"
              onChange={(e) => set({ tipeMateri: e.target.value.trim() ? e.target.value : undefined })}
            />
          )}
          {saran.length === 0 && (
            <datalist id={idMateri}>
              {saran.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          )}
        </label>
        )}

        <label className="tka-editor-cek">
          <input type="checkbox" checked={!!soal.rumus} onChange={(e) => set({ rumus: e.target.checked || undefined })} />
          <span>
            Tampilkan rumus (<code>$…$</code>)
          </span>
        </label>
      </div>

      {/* Domain penilaian: utamanya TKA IPA; tetap tampil jika soal sudah punya label. */}
      {(mapel === 'TKA IPA' || !!soal.domainTka) && (
        <div className="tka-editor-baris">
          <label className="tka-editor-kolom tka-editor-kolom--lebar">
            <span>Domain penilaian</span>
            <select
              className="soal-input"
              value={normalisasiDomainTka(soal.domainTka) ?? ''}
              onChange={(e) => {
                const v = e.target.value
                set({
                  domainTka: v
                    ? (v as DomainTka)
                    : undefined,
                })
              }}
              aria-label="Domain penilaian TKA"
            >
              <option value="">— belum ditandai —</option>
              {URUTAN_DOMAIN_TKA.map((d) => (
                <option key={d} value={d}>
                  {NAMA_DOMAIN_TKA[d]}
                </option>
              ))}
            </select>
            <small className="tka-editor-bantu">
              {normalisasiDomainTka(soal.domainTka)
                ? DESKRIPSI_DOMAIN_TKA[normalisasiDomainTka(soal.domainTka)!]
                : `Opsional. Pilih yang lebih dominan (bukan campuran). Dipakai untuk memisahkan skor di laporan. Bisa diisi manual${bolehAnalisisKuisAi(auth.currentUser?.uid) ? ' atau nanti dari usulan AI paket' : ''}.`}
            </small>
          </label>
        </div>
      )}

      {soal.tipe === 'bs' && (
        <div className="tka-editor-baris">
          <label className="tka-editor-kolom">
            <span>Label kolom pertama (bawaan: Benar)</span>
            <input
              className="soal-input"
              maxLength={30}
              value={soal.labelBenar ?? ''}
              placeholder="Benar / Sesuai / Relevan"
              onChange={(e) => set({ labelBenar: e.target.value.trim() ? e.target.value : undefined })}
            />
          </label>
          <label className="tka-editor-kolom">
            <span>Label kolom kedua (bawaan: Salah)</span>
            <input
              className="soal-input"
              maxLength={30}
              value={soal.labelSalah ?? ''}
              placeholder="Salah / Tidak sesuai / Tidak relevan"
              onChange={(e) => set({ labelSalah: e.target.value.trim() ? e.target.value : undefined })}
            />
          </label>
        </div>
      )}
    </>
  )

  if (tka) {
    return (
      <section className="tka-editor" aria-label="Pengaturan TKA">
        {kepala}
        {isi}
      </section>
    )
  }

  return (
    <details
      className="tka-editor tka-editor--mapel"
      open={terbuka}
      onToggle={(e) => setTerbuka((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary
        className="tka-editor-ringkas"
        style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}
      >
        <span aria-hidden="true">{terbuka ? '▾' : '▸'}</span>
        <div style={{ flex: 1, minWidth: 0 }}>{kepala}</div>
      </summary>
      {terbuka && isi}
    </details>
  )
}
