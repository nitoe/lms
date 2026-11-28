/**
 * Klien latihan mandiri siswa — memanggil CF latihanMandiriLms.
 * Bank soal tidak pernah dibaca langsung dari klien.
 */
import { httpsCallable } from 'firebase/functions'
import { functions } from './firebase'
import type {
  HasilLatihanMandiri,
  JumlahLatihanMandiri,
  PaketLatihanMeta,
  SesiLatihanGenerate,
  TipeLatihanMandiri,
} from '../types/latihanMandiri'
import type { JawabanSoal } from '../types/soal'

type CfPayload = Record<string, unknown>

async function panggil<T>(data: CfPayload): Promise<T> {
  const fn = httpsCallable(functions, 'latihanMandiriLms')
  const res = await fn(data)
  return res.data as T
}

/** Daftar paket siap (meta saja) untuk kelas siswa, non-TKA. */
export async function daftarPaketLatihanMandiri(): Promise<PaketLatihanMeta[]> {
  const data = await panggil<{ paket: PaketLatihanMeta[] }>({ aksi: 'daftar' })
  return Array.isArray(data?.paket) ? data.paket : []
}

/** Generate sesi: soal tanpa kunci. */
export async function generateLatihanMandiri(input: {
  paketId: string
  jumlah: JumlahLatihanMandiri
  tipe: TipeLatihanMandiri[]
}): Promise<SesiLatihanGenerate> {
  return panggil<SesiLatihanGenerate>({
    aksi: 'generate',
    paketId: input.paketId,
    jumlah: input.jumlah,
    tipe: input.tipe,
  })
}

/** Submit jawaban → skor server + catat ke lms_latihan_mandiri (portal ortu nanti). */
export async function selesaiLatihanMandiri(input: {
  sesiId: string
  jawaban: Record<string, JawabanSoal>
}): Promise<HasilLatihanMandiri> {
  return panggil<HasilLatihanMandiri>({
    aksi: 'selesai',
    sesiId: input.sesiId,
    jawaban: input.jawaban,
  })
}
