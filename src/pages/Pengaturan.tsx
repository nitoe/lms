import { useAiTampil } from '../lib/pengaturanAi'
import '../styles/ruang.css'
import '../styles/pengaturan.css'

/**
 * Pengaturan akun pemilik AI. Saat ini satu saklar: tampilkan / sembunyikan semua fitur bantuan AI
 * di antarmuka. Hanya menyembunyikan tampilan; tidak ada data yang diubah atau dihapus.
 * Rute dijaga WajibPemilikAi di App.tsx (ANTIREGRESI §Pengaturan.SaklarAi).
 */
export default function Pengaturan() {
  const [tampil, ubah] = useAiTampil()

  return (
    <div className="rg-halaman">
      <header className="rg-kepala">
        <div>
          <h2 className="rg-judul">Pengaturan</h2>
          <p className="rg-sub">Pengaturan tampilan untuk akun ini. Berlaku di perangkat dan peramban yang sedang dipakai.</p>
        </div>
      </header>

      <section className="rg-panel" aria-label="Fitur bantuan AI">
        <div className="peng-baris">
          <div className="peng-baris-teks">
            <h3 className="peng-baris-judul" id="peng-ai-judul">Tampilkan fitur bantuan AI</h3>
            <p className="peng-baris-ket">
              Bila dimatikan, semua tombol dan panel AI disembunyikan dari tampilan (generate soal, materi,
              pengumuman, isi tugas, rubrik, penilaian bukti, analisis kuis, dan pilihan kualitas AI). Tampilan
              menjadi sama dengan akun guru lain, misalnya saat sosialisasi. Data dan hasil AI yang sudah tersimpan
              tidak berubah, dan fitur kembali muncul begitu saklar dinyalakan.
            </p>
            <span className={`peng-status ${tampil ? 'peng-status--on' : 'peng-status--off'}`} role="status">
              <span className="peng-titik" aria-hidden />
              {tampil ? 'Fitur AI sedang tampil' : 'Fitur AI sedang disembunyikan'}
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={tampil}
            aria-labelledby="peng-ai-judul"
            className={`peng-saklar ${tampil ? 'peng-saklar--on' : ''}`}
            onClick={() => ubah(!tampil)}
          >
            <span className="peng-saklar-bulat" />
          </button>
        </div>
        <div className="rg-panel-kaki">
          Pengaturan ini hanya memengaruhi tampilan. Halaman yang sedang terbuka di tab lain baru mengikuti
          setelah dimuat ulang.
        </div>
      </section>
    </div>
  )
}
