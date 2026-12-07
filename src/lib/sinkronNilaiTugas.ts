import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'

export type HasilSinkronNilaiTugas = {
  ok: boolean
  jenis: string
  semester: string
  tahunAjaran: string
  nSiswa: number
  nTp: number
  tp: string[]
  ditulis: number
  dilewati: number
  koleksi: string
  /** Sisa jenis lama yang dibersihkan (tugas pindah SLM ↔ STS/SAS atau TP dilepas). Ada sejak v3. */
  dibersihkan?: {
    slmDiperbarui: number
    slmDihapus: number
    slmDilewatiManual: number
    asesmenDihapus: number
  }
  /** TP yang dimasukkan ke cakupan STS/SAS di Penilaian (hanya untuk STS/SAS). Ada sejak v3. */
  cakupan?: { tpDitambah: number; dokDibuat: number }
}

export async function sinkronNilaiTugasKePenilaian(input: {
  tugasId: string
  overwrite?: boolean
  semester?: '1' | '2'
  tahunAjaran?: string
}): Promise<HasilSinkronNilaiTugas> {
  const fn = httpsCallable<typeof input, HasilSinkronNilaiTugas>(functions, 'sinkronNilaiTugasLms')
  const res = await fn(input)
  return res.data
}
