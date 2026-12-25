# Periode akademik di LMS

## Sumber kebenaran

LMS **tidak** membuat koleksi pengaturan sendiri. Periode aktif diambil dari aplikasi Penilaian (Firebase project yang sama):

| Sumber | Koleksi / dokumen | Keterangan |
|--------|-------------------|------------|
| Utama | `periode_akademik/{id}` | `isDefault: true` → periode aktif |
| Legacy | `config/akademik` | `tahunAjaran` + `semesterAktif` |
| Fallback | kalender + default sekolah | Juli–Des = S1; Jan–Jun = S2. Default keras: **2026/2027 semester 2** |

Semester kanonis: **`'1'`** (ganjil) | **`'2'`** (genap) — sama dengan Penilaian (bukan string `ganjil`/`genap` di field Firestore).

## Field di dokumen LMS

Pada `lms_kuis` dan `lms_tugas`:

```ts
tahunAjaran?: string  // "2026/2027"
semester?: '1' | '2'
```

- **Buat baru:** otomatis diisi dari periode aktif (boleh di-override di form nanti).
- **Dokumen lama:** kosong → tampil di filter «Tanpa label»; migrasi admin mengisi tanpa menimpa field yang sudah ada.

## Filter daftar

Query Firestore tetap `kelas` / `kelasList` + `mapel`. Filter semester di **klien** (`filterByPeriode`) agar tidak memaksa composite index baru di fase 1.

Komponen: `PeriodeFilterBar` + `filterByPeriode` / `ringkasanFilterPeriode`.

Integrasi UI (fase 1 lanjut / fase 2):

1. `KuisPanel` / dashboard kuis ruang kelas — bungkus daftar dengan filter.
2. `TugasDashboard` / daftar tugas — sama.
3. Katalog siswa — default periode aktif (opsional: siswa hanya melihat item periode aktif + tanpa filter UI rumit).

## Migrasi

Panel admin: `MigrasiPeriodePanel` (tempatkan di Beranda admin / panel kurikulum).

Urutan inferensi: `waktuMulai` (kuis) / `tenggat` (tugas) → `createdAt` → periode aktif.

Dry-run wajib dicoba dulu. Nilai yang sudah masuk rapor Penilaian **aman** (koleksi nilai Penilaian terpisah).

## Sinkron nilai

Saat CF / tombol sinkron, sertakan `tahunAjaran` + `semester` dari dokumen sumber. Tanpa field → peringatan di UI (fase 2: blokir sync sampai diisi).

## Rules

Tidak ada match baru. `periode_akademik` dan `config/akademik` sudah diatur di rules SDM01Penilaian. Deploy rules **tidak wajib** hanya untuk fitur ini.

## File inti

| Path | Peran |
|------|--------|
| `src/types/periodeAkademik.ts` | Tipe + helper label/kalender |
| `src/lib/periodeAkademik.ts` | Baca aktif, migrasi |
| `src/lib/filterPeriode.ts` | Filter klien |
| `src/components/PeriodeFilterBar.tsx` | UI filter |
| `src/components/MigrasiPeriodePanel.tsx` | UI migrasi admin |
| `src/types/kuis.ts` / `tugas.ts` | Field baru |
| `src/lib/kuis.ts` / `tugas.ts` | Default saat create + update |
