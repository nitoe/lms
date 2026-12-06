import type { KonsistensiTugasAi } from '../lib/nilaiTugasAi'

/**
 * Keterangan konsistensi penilaian AI untuk TUGAS: hasil tersimpan vs baru, cek ganda, model, peringatan, dan
 * tombol «Nilai ulang». Dipakai UsulanNilaiAiDialog dan PengumpulanPanel. ANTIREGRESI §Tugas.NilaiAi.v3.
 * `konsistensi` OPSIONAL (respons function lama tetap tampil tanpa komponen ini).
 */
export default function StatusPenilaianTugasAi({
  konsistensi: k,
  onNilaiUlang,
  busy,
  ringkas = false,
}: {
  konsistensi?: KonsistensiTugasAi
  /** Tanpa ini tombol «Nilai ulang» tidak ditampilkan. */
  onNilaiUlang?: () => void
  busy: boolean
  /** Satu baris kecil (dipakai di baris pengumpulan). */
  ringkas?: boolean
}) {
  if (!k) return null
  const tgl = k.dibuatMs
    ? new Date(k.dibuatMs).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : ''
  const peringatan: string[] = []
  if (k.modelCadangan) {
    peringatan.push(`Model utama sedang tidak tersedia; penilaian memakai model cadangan${k.model ? ` (${k.model})` : ''}.`)
  }
  if (k.modelCampur) peringatan.push('Penilai memakai model yang berbeda-beda; hasil bisa kurang seragam.')
  if (k.butirBelumTerkunci > 0) {
    peringatan.push(
      `${k.butirBelumTerkunci} butir BELUM tersimpan karena penilai AI yang berhasil kurang (gagal sebagian atau tidak sepakat). «Nilai ulang» akan mencobanya lagi.`,
    )
  }
  if (k.butirPerluDicek > 0) {
    peringatan.push(`${k.butirPerluDicek} butir ditandai karena penilai AI tidak sepakat atau bukti tidak terlihat jelas — periksa sendiri.`)
  }
  if (k.rubrikSumber === 'heuristik') {
    peringatan.push('Butir pemeriksaan disusun sederhana karena AI perancang rubrik gagal; hasil belum sepenuhnya mengikuti instruksi.')
  }
  if (k.narasiOtomatis) {
    peringatan.push('Umpan balik memakai versi sederhana karena penulis AI gagal; skor tidak terpengaruh.')
  }
  const status = k.dariCache
    ? `Hasil tersimpan${tgl ? ` (dinilai ${tgl})` : ''}: bukti yang sama selalu mendapat hasil yang sama; penilai AI tidak dipanggil.`
    : `${k.konsensus > 1 ? 'Cek ganda: 2 penilai AI (penilai ke-3 hanya untuk butir yang berbeda)' : 'Dinilai 1 penilai AI'}${
        k.model ? ` · ${k.model}` : ''
      }. Hasil disimpan agar percobaan berikutnya sama.`

  const tombol = onNilaiUlang ? (
    <button
      type="button"
      className="tg-btn"
      disabled={busy}
      onClick={() => {
        if (
          window.confirm(
            'Nilai ulang akan memanggil AI lagi dan MENGGANTI hasil tersimpan; skor bisa berubah. Lanjutkan?',
          )
        ) {
          onNilaiUlang()
        }
      }}
    >
      {busy ? 'Menilai…' : 'Nilai ulang'}
    </button>
  ) : null

  return (
    <div
      className="td-hint"
      style={{
        margin: ringkas ? '0.25rem 0' : '0.5rem 0',
        padding: '0.4rem 0.6rem',
        borderLeft: `3px solid ${k.dariCache ? '#15803d' : '#94a3b8'}`,
      }}
    >
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center', justifyContent: 'space-between' }}>
        <span style={k.dariCache ? { color: '#166534', fontWeight: 600 } : undefined}>{status}</span>
        {tombol}
      </div>
      {peringatan.map((t, i) => (
        <p key={i} style={{ margin: '0.25rem 0 0', color: '#92400e' }}>
          {t}
        </p>
      ))}
    </div>
  )
}
