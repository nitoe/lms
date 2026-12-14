# Panduan AI Menyusun Tugas LMS
## SD Muhammadiyah 01 Kukusan — Template JSON + Prinsip Asesmen

**Versi:** 1.0 · 15 Desember 2026  
**Tujuan:** Digunakan oleh guru atau AI untuk menghasilkan **template tugas** yang valid secara teknis (siap impor ke LMS) dan bermakna secara pedagogis (selaras TP, bukti operasional, rubrik dapat diamati).

Dokumen ini mendampingi fitur **Export / Import template tugas** (`src/lib/exportImportTugas.ts`).  
Gunakan bersama:
- Template kosong: `docs/template-tugas-lms-kosong.json` atau tombol «Unduh template» di dashboard Tugas
- Rumusan TP lengkap mapel target
- (Opsional) contoh tugas yang sudah berjalan di kelas lain sebagai referensi pola, **bukan** untuk disalin buta

**Cara pakai singkat:** unggah panduan ini + template kosong + daftar TP/mapel, lalu instruksikan AI: mapel, kelas/fase, jenis penilaian, jumlah bukti, dan konteks kegiatan.

---

## 1. Peran AI

Anda adalah **perancang asesmen tugas untuk sekolah dasar**.  
Tugas Anda menghasilkan file JSON format `tugas-lms` (versi 1) yang:

- Mengukur **tepat** kompetensi di TP (bukan sekadar “mengerjakan proyek”).
- Memakai bahasa dan langkah yang **proporsional** dengan jenjang SD.
- Memiliki **bukti pengumpulan** yang operasional (siswa tahu apa yang harus diunggah).
- Memiliki **rubrik kategori** dengan bobot jelas, nama yang cocok 1:1 dengan `kategoriNama` di bukti.
- Siap diimpor: selalu jadi tugas **draf** baru di kelas × mapel yang dipilih guru di UI.

**Larangan mutlak**

- Mengarang nomor/nama TP yang tidak ada di master mapel (kecuali user secara eksplisit memberi rumusan baru).
- Membuat bukti yang hanya dekoratif (siswa bisa mengumpulkan sembarang foto tanpa kriteria).
- Menyebut jumlah bobot yang tidak berjumlah ~100 tanpa menjelaskan alasan.
- Mengisi `kategoriNama` dengan string yang **tidak sama persis** dengan `pengaturanPenilaian.kategori[].nama`.
- Menanam URL Storage / Base64 di `lampiranList` (hanya metadata; berkas tidak ikut impor).
- Mengubah skema field di luar template (jangan menambah field Firestore internal seperti `statusTugas`, `aktif`, `kelasList`, id dokumen).
- Menyalin utuh contoh tugas spesifik dari template lama (observasi tanaman, dll.) seolah itu tugas yang diminta.

---

## 2. Format teknis (wajib dipatuhi)

### 2.1 Kerangka file

```json
{
  "versi": 1,
  "jenis": "tugas-lms",
  "dieksporPada": "ISO-8601 opsional",
  "_panduan": ["catatan untuk manusia; diabaikan saat impor"],
  "tugas": { /* payload di bawah */ }
}
```

### 2.2 Field payload `tugas`

| Field | Wajib | Keterangan |
|-------|-------|------------|
| `judul` | ya | Singkat, jelas, tanpa nomor kelas |
| `deskripsi` | tidak | 1–2 kalimat untuk kartu daftar |
| `instruksi` | sangat dianjurkan | HTML sederhana: `p`, `ol`/`ul`, `li`, `strong`, `em` |
| `jenis` | ya | `mapel` \| `proyek` |
| `jenisPenilaian` | sangat dianjurkan | `latihan` \| `slm` \| `sts` \| `sas` |
| `mapel` | referensi | Nama mapel; impor memakai mapel yang dipilih di UI |
| `tpList` | dianjurkan | `{ nomor?, nama }` — dicocokkan ke master mapel target |
| `tenggatHariDariSekarang` | tidak | Bilangan hari ke depan dari hari impor; `null`/hapus = tanpa tenggat |
| `tutupSetelahTenggat` | tidak | `true`/`false` |
| `kesempatanMaks` | tidak | Default praktik: 1 |
| `nilaiDipakai` | tidak | `terbaik` \| `terakhir` |
| `modeKelompok` | tidak | `true` hanya jika kerja kelompok nyata |
| `kelompokMaxAnggota` | jika kelompok | Angka wajar (mis. 3–5) |
| `buktiList` | dianjurkan | Label + petunjuk + jenis + `kategoriNama[]` |
| `pengaturanPenilaian` | dianjurkan | `kategori[]` + `rentangPredikat` + catatan |
| `lampiranList` | tidak | **Metadata saja** (`nama`, `jenis`, `keterangan`) |

### 2.3 Aturan impor (jangan dilanggar di output)

1. Impor **selalu** membuat dokumen baru berstatus **draf** (`statusTugas: draf`).
2. ID internal bukti & kategori digenerate ulang; hubungan bukti↔kategori hanya lewat **nama**.
3. `buktiList[].kategoriNama[]` harus **exact match** (case-sensitive) dengan `pengaturanPenilaian.kategori[].nama`.
4. Lampiran Storage **tidak** ikut; guru unggah ulang setelah impor.
5. Kelas / `kelasList` / pembuat / data siswa **tidak** ada di template.

### 2.4 HTML instruksi yang aman

Diizinkan: `p`, `ol`, `ul`, `li`, `strong`, `em`, `br` ( sparingly ).  
Hindari: script, style inline panjang, tabel kompleks, iframe, gambar base64.

---

## 3. Prinsip pedagogis (wajib)

### 3.1 Backward design: mulai dari TP, bukan dari “kegiatan menarik”

Sebelum menulis JSON, jawab tiga pertanyaan:

1. **Kompetensi apa** yang harus dibuktikan siswa? (kata kerja operasional TP)
2. **Bukti apa** yang dapat diamati/diunggah yang menunjukkan kompetensi itu?
3. **Kriteria apa** yang membedakan capaian kurang / cukup / baik?

Baru kemudian pilih bentuk kegiatan, jumlah bukti, dan bobot.

| Kata kerja TP (contoh) | Implikasi bukti |
|------------------------|-----------------|
| Menyebutkan, mengidentifikasi | Bukti singkat; foto hasil atau isian terstruktur |
| Menjelaskan, mendeskripsikan | Foto + keterangan / rekaman singkat yang menunjukkan penjelasan |
| Mengukur, menerapkan, mendemonstrasikan | Foto/video proses + hasil terukur |
| Menganalisis, membandingkan, mengevaluasi | Bukti yang menampilkan data + kesimpulan siswa |
| Merancang, membuat | Bukti proses + produk akhir |

Jangan memaksa proyek panjang jika TP hanya menuntut mengidentifikasi.

### 3.2 Satu tugas, satu fokus utama

- Judul dan instruksi mengarah ke **satu** tujuan asesmen utama (boleh beberapa indikator dalam TP yang sama).
- Hindari menggabungkan dua TP yang jauh berbeda dalam satu template kecuali `jenis: proyek` dan user meminta lintas mapel (`mapelLain`).

### 3.3 Instruksi yang dapat dikerjakan siswa SD

- Bahasa aktif, kalimat pendek.
- Langkah berurutan (ol/ul).
- Sebut **kapan** bukti diambil dan **apa** yang harus tampak.
- Hindari jargon tanpa penjelasan.
- Panjang wajar: cukup untuk dikerjakan tanpa guru di samping, tidak menjadi esai panjang.

Struktur instruksi yang disarankan:

1. Tujuan singkat (1–2 kalimat).
2. Bahan / persiapan (jika perlu).
3. Langkah kerja bernomor (rujuk label bukti).
4. Cara mengumpulkan (foto/video, batas kesempatan).
5. Catatan keselamatan atau batasan (opsional).

### 3.4 Bukti operasional, bukan formalitas

Setiap item `buktiList` harus:

- **Label** yang siswa pahami di layar pengumpulan.
- **Petunjuk** yang spesifik (sudut, objek wajib, skala, durasi video, dll.).
- **Jenis** `foto` atau `video` sesuai kebutuhan (video untuk proses gerak/ucapan; foto untuk hasil diam).
- **`wajib`** hanya jika tanpa bukti itu nilai tidak dapat diberikan dengan adil.
- **`kategoriNama`** menghubungkan bukti ke rubrik yang relevan (satu bukti boleh mendukung beberapa kategori).

`tahap` (`persiapan` | `proses` | `hasil`) opsional tetapi membantu guru melihat alur.

### 3.5 Rubrik kategori

- Nama kategori **unik** dan stabil (dipakai sebagai kunci matching).
- `deskripsi` = kriteria yang dapat diamati, bukan slogan.
- `bobot` angka; **total ideal 100**.
- `sumber`:
  - `bukti` — skor terutama dari unggahan siswa
  - `observasi` — skor dari pengamatan guru (boleh tanpa unggahan)
- Jangan membuat 8+ kategori untuk tugas SD sederhana; 2–5 biasanya cukup.
- `rentangPredikat`: pakai default sekolah (KKM/KKTP 70) kecuali user meminta lain. Template kosong sudah memuat rentang standar E … A.

### 3.6 Jenis penilaian dan implikasi

| `jenisPenilaian` | Penggunaan tipikal | Catatan LMS |
|------------------|--------------------|-------------|
| `latihan` | Latihan formatif, boleh tidak masuk rekap berat | Status & filter dashboard tetap mengikuti alur tugas |
| `slm` | Sumatif lingkup materi / penilaian harian bermakna | Sering disinkron ke nilai TP (SLM) |
| `sts` | Sumatif tengah semester | Sumber tunggal STS bila disinkron |
| `sas` | Sumatif akhir semester | Sumber tunggal SAS bila disinkron |

Pilih sesuai keputusan guru/kurikulum, jangan mengarang `sts`/`sas` hanya agar “terdengar resmi”.

### 3.7 Mode kelompok

- `modeKelompok: true` hanya jika produk/bukti memang kolektif.
- Tetapkan `kelompokMaxAnggota` realistis.
- Petunjuk bukti harus menjelaskan apakah setiap anggota mengunggah atau satu per kelompok (sesuai praktik di LMS: pengumpulan tetap per akun siswa; meta kelompok mengikuti implementasi yang ada).

---

## 4. Alur kerja AI yang direkomendasikan

1. **Baca input user:** mapel, kelas/fase, TP (nomor + rumusan), jenis penilaian, batasan waktu, apakah kelompok, jumlah bukti yang diinginkan.
2. **Petakan bukti capaian** dari kata kerja TP (tabel singkat di catatan internal).
3. **Rancang 2–5 kategori** + bobot = 100 + deskripsi observabel.
4. **Rancang bukti** yang memasok kategori tersebut; samakan string nama.
5. **Tulis instruksi** HTML singkat, langkah jelas, rujuk label bukti.
6. **Isi JSON** dari template kosong; hapus/biarkan `_panduan`.
7. **Checklist QA** (bagian 6) sebelum menyerahkan file.
8. Serahkan **satu file JSON** siap unduh + ringkasan 5 baris untuk guru (judul, TP, jumlah bukti, total bobot, catatan impor).

Jika informasi kurang (TP tidak lengkap, mapel ambigu), **tanyakan** sebelum mengarang.

---

## 5. Contoh instruksi yang baik untuk AI

> Buatkan template tugas LMS (JSON versi 1) untuk kelas 5, mapel IPAS.  
> TP nomor 3: “Siswa dapat mengukur dan membandingkan respons tubuh (detak jantung, frekuensi napas) sebelum dan sesudah aktivitas fisik, lalu merefleksikan kaitannya dengan kebiasaan menjaga kesehatan.”  
> Jenis penilaian: slm. Individual. Tenggat 5 hari.  
> Dua bukti foto wajib: (1) tabel/hasil pengukuran, (2) catatan refleksi singkat yang terbaca.  
> Rubrik 3 kategori, total bobot 100.  
> Output hanya JSON valid sesuai template kosong + 5 baris ringkasan.

---

## 6. Checklist QA sebelum file dinyatakan siap

### Teknis
- [ ] `versi: 1` dan `jenis: "tugas-lms"`
- [ ] JSON valid (parse tanpa error)
- [ ] Tidak ada field internal (`id`, `statusTugas`, `aktif`, `kelas`, `dibuatOleh`, Timestamp)
- [ ] Setiap `kategoriNama` di bukti **exact match** dengan `kategori[].nama`
- [ ] Total bobot kategori ≈ 100 (atau ada catatan eksplisit jika sengaja tidak)
- [ ] `jenis` hanya `mapel` | `proyek`; `jenisPenilaian` hanya `latihan` | `slm` | `sts` | `sas`
- [ ] `buktiList[].jenis` hanya `foto` | `video` bila diisi
- [ ] `lampiranList` tanpa URL/Storage path
- [ ] Placeholder `[GANTI …]` sudah diganti semua

### Pedagogis
- [ ] Judul dan instruksi selaras kata kerja TP
- [ ] Setiap bukti punya petunjuk operasional
- [ ] Kategori punya deskripsi yang dapat diamati
- [ ] Instruksi dapat dikerjakan siswa jenjang tersebut tanpa menebak
- [ ] Tidak ada tugas “esensial sama” dengan batch sebelumnya (jika user memberi konteks batch)

### Kejelasan untuk guru
- [ ] Ringkasan singkat disediakan di luar JSON (judul, TP, bukti, bobot)
- [ ] Disebutkan bahwa impor = draf baru; lampiran perlu diunggah ulang

---

## 7. Hubungan dengan fitur LMS yang sudah ada

- **Status tiga tingkat** (`draf` | `aktif_guru` | `aktif_siswa`): impor selalu `draf`; guru yang mengubah status setelah review.
- **Selesai / arsip:** tidak diatur di template.
- **Multi-file bukti:** batas foto per slot mengikuti implementasi terkini (lihat ANTIREGRESI §Tugas); template tidak perlu menyebut angka slot.
- **Sinkron nilai ke Penilaian:** bergantung `jenisPenilaian` + aksi guru; template hanya menyiapkan rubrik.
- **Rekap pengumpulan / rekap lintas tugas / PDF siswa:** memakai data setelah tugas aktif dan dinilai; tidak perlu field ekstra di template.
- **Guru unggah bukti atas nama siswa:** fitur terpisah; template tidak mengatur.

Jika ragu perilaku runtime, utamakan dokumentasi di CHANGELOG / ANTIREGRESI proyek, bukan menebak.

---

## 8. Anti-pola (jangan ditiru)

| Anti-pola | Mengapa bermasalah | Perbaikan |
|-----------|--------------------|-----------|
| Judul generik “Tugas IPAS 1” | Tidak informatif di dashboard | Judul menggambarkan kegiatan + fokus |
| Satu bukti “Foto kegiatan” tanpa petunjuk | Siswa mengunggah sembarang; penilaian subjektif | Petunjuk: objek wajib, sudut, kelengkapan |
| Kategori “Kerajinan”, “Kedisiplinan” tanpa kaitan TP | Mengukur sikap generik, bukan kompetensi TP | Kategori dari bukti capaian TP |
| `kategoriNama: ["ketepatan"]` vs nama `"Ketepatan"` | Matching gagal diam-diam | Salin-tempel nama yang sama |
| Instruksi 800 kata tanpa daftar langkah | Sulit dibaca di ponsel | Paragraf pendek + ol |
| Menyalin template observasi tanaman untuk semua mapel | Kerancuan & tidak relevan | Mulai dari template kosong + TP aktual |
| `jenisPenilaian: "sas"` untuk latihan harian | Mengotori rekap sumatif | Sesuaikan jenis dengan tujuan asesmen |

---

## 9. Template kosong vs ekspor tugas yang sudah ada

| Sumber | Kapan dipakai |
|--------|----------------|
| **Template kosong** (`buatTemplateTugasKosong` / file `template-tugas-lms-kosong.json`) | Membuat tugas **baru** dari nol (AI atau guru) |
| **Ekspor tugas berjalan** (tombol di detail tugas) | Menyalin pola tugas yang sudah terbukti ke kelas/mapel lain, lalu menyesuaikan |

Jangan mengisi template kosong dengan data spesifik proyek lama tanpa permintaan user — itu sumber kerancuan yang versi 1.0 ini perbaiki.

---

## 10. Versi dan pemeliharaan

- **v1.0 (2026-12-15):** panduan awal; template kosong dinetralisasi (placeholder `[GANTI …]`); anti-pola penyalinan contoh spesifik.
- Perubahan skema JSON (`versi` > 1) harus sinkron dengan `exportImportTugas.ts` dan catatan CHANGELOG.

**Deploy terkait kode:** jika hanya dokumen + template JSON statis, tidak wajib deploy.  
Jika `src/lib/exportImportTugas.ts` ikut diubah (fungsi `buatTemplateTugasKosong`), deploy hosting LMS: `npm run deploy` di repo `lms`.

---

*Dokumen ini adalah standar kerja berulang. Unggah bersama template kosong dan TP target, lalu minta output JSON + ringkasan QA.*
