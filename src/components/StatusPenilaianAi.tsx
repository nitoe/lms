import type { HasilAnalisisSiswaAi } from '../lib/analisisKuisAi'

/**
 * Keterangan konsistensi penilaian AI: hasil tersimpan vs baru, jumlah penilai, model, peringatan, dan
 * tombol «Nilai ulang». Dipakai OfflineKuisPanel dan HasilKuisPanel. ANTIREGRESI §Kuis.AiNilai.v3.
 * Field `konsistensi` OPSIONAL (respons lama tetap tampil tanpa komponen ini).
 */
export default function StatusPenilaianAi({
  hasil,
  onNilaiUlang,
  onBuatRingkasan,
  busy,
}: {
  hasil: HasilAnalisisSiswaAi
  onNilaiUlang: () => void
  /** Menulis ringkasan + saran belajar (opsional, biaya kecil karena skor sudah tersimpan). */
  onBuatRingkasan?: () => void
  busy: boolean
}) {
  const k = hasil.konsistensi
  if (!k) return null
  const tgl = k.dibuatMs
    ? new Date(k.dibuatMs).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
    : ''
  const peringatan: string[] = []
  if (k.modelCadangan) {
    peringatan.push(
      `Model utama sedang tidak tersedia; penilaian memakai model cadangan${k.model ? ` (${k.model})` : ''}.`,
    )
  }
  if (k.modelCampur) peringatan.push('Penilai memakai model yang berbeda-beda; hasil bisa kurang seragam.')
  if (k.butirBelumTerkunci > 0) {
    peringatan.push(
      `${k.butirBelumTerkunci} butir BELUM tersimpan karena penilai AI yang berhasil kurang (gagal sebagian atau tidak sepakat). Klik «Nilai ulang» untuk mencoba lagi.`,
    )
  }
  if (k.butirPerluDicek > 0) {
    peringatan.push(
      `${k.butirPerluDicek} butir ditandai ⚠ karena penilai AI tidak sepakat — periksa sendiri sebelum menerapkan skor.`,
    )
  }
  if (k.ringkasanOtomatis) {
    peringatan.push('Ringkasan memakai versi sederhana karena penulis umpan balik AI gagal; skor tidak terpengaruh.')
  }

  return (
    <div className="space-y-1 rounded-lg border border-slate-200 bg-white/70 px-3 py-2 text-[11px] text-slate-600">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={k.dariCache ? 'font-medium text-emerald-800' : 'text-slate-600'}>
          {k.dariCache
            ? `Skor tersimpan${tgl ? ` (dinilai ${tgl})` : ''}. Jawaban yang sama selalu mendapat nilai yang sama; AI tidak dipanggil.`
            : `${k.konsensus > 1 ? 'Cek ganda: 2 penilai AI (penilai ke-3 hanya untuk butir yang berbeda)' : 'Dinilai 1 penilai AI'}${
                k.model ? ` · ${k.model}` : ''
              }.${k.butirDariCache > 0 ? ` ${k.butirDariCache} butir memakai hasil tersimpan.` : ''} Hasil disimpan agar percobaan berikutnya sama.`}
        </p>
        <button
          type="button"
          className="lms-btn-secondary text-[11px]"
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
      </div>
      {k.ringkasanDilewati && onBuatRingkasan ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-slate-500">Ringkasan dan saran belajar belum dibuat (opsional).</p>
          <button type="button" className="lms-btn-secondary text-[11px]" disabled={busy} onClick={onBuatRingkasan}>
            {busy ? 'Menulis…' : 'Buat ringkasan & saran belajar'}
          </button>
        </div>
      ) : null}
      {peringatan.map((t, i) => (
        <p key={i} className="text-amber-800">
          {t}
        </p>
      ))}
    </div>
  )
}
