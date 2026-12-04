import type { AppUser } from '../types/user'
import {
  daftarRuangKelas,
  kelasWali,
  perluasDenganMapelMaster,
  type RuangKelas,
} from './kelasLms'
import { getDaftarMapel } from './mapelData'

/**
 * Sumber TUNGGAL daftar kelas×mapel yang boleh dikelola seorang guru di halaman-halaman LMS:
 * penugasan (guru bidang studi) + semua mapel master untuk setiap kelas yang diwalikan (guru kelas).
 * Dipakai Beranda, Ruang Kelas, Rekap Nilai, dan Rekap Kuis agar konsisten
 * (ANTIREGRESI §83.1 dan §Ruang.WaliSemuaMapel). Jangan membuat gerbang sendiri di halaman.
 *
 *  - tidak_perlu  : bukan wali kelas, daftar = penugasan saja
 *  - ok           : wali; daftar sudah diperluas dengan master mapel
 *  - master_kosong: wali, tetapi koleksi `mapel` kosong (daftar = penugasan saja)
 *  - gagal        : wali, tetapi master mapel gagal dimuat (daftar = penugasan saja)
 */
export type StatusPerluasanWali = 'tidak_perlu' | 'ok' | 'master_kosong' | 'gagal'

export type RuangGuru = {
  ruang: RuangKelas[]
  kelasWali: string[]
  status: StatusPerluasanWali
}

export async function muatRuangGuru(profil: AppUser | null): Promise<RuangGuru> {
  const dasar = daftarRuangKelas(profil)
  const wali = kelasWali(profil)
  if (!wali.length) return { ruang: dasar, kelasWali: wali, status: 'tidak_perlu' }

  try {
    const mapel = await getDaftarMapel()
    if (!mapel.length) return { ruang: dasar, kelasWali: wali, status: 'master_kosong' }
    return { ruang: perluasDenganMapelMaster(profil, mapel), kelasWali: wali, status: 'ok' }
  } catch (e) {
    console.warn('ruang guru: gagal memuat master mapel untuk wali', e)
    return { ruang: dasar, kelasWali: wali, status: 'gagal' }
  }
}
