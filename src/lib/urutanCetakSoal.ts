/**
 * Urutan & nomor soal sama lembar cetak PDF/Word:
 * objektif (pg/pgk/bs/jodoh) → isian → uraian.
 * Satu sumber untuk export cetak, input offline, dan analisis.
 * ANTIREGRESI §Kuis.CetakNomor, §Kuis.OfflineUrutanCetak.
 */
import type { SoalKuis } from '../types/kuis'

export type ItemSoalCetak = { no: number; s: SoalKuis }

export function urutanCetakSoal(soal: SoalKuis[]): ItemSoalCetak[] {
  const objektif: SoalKuis[] = []
  const isian: SoalKuis[] = []
  const uraian: SoalKuis[] = []
  for (const s of soal) {
    if (s.tipe === 'uraian') uraian.push(s)
    else if (s.tipe === 'isian') isian.push(s)
    else objektif.push(s)
  }
  return [...objektif, ...isian, ...uraian].map((s, i) => ({ no: i + 1, s }))
}
