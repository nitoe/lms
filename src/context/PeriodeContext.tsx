/**
 * Periode kerja staf LMS (pilihan login / switcher header).
 * Pola sama SDM01Penilaian PeriodeContext — localStorage sd m01.periodeId.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { PeriodeAkademik } from '../types/periodeAkademik'
import { labelPeriode } from '../types/periodeAkademik'
import {
  bacaPeriodeIdTersimpan,
  daftarPeriodeKerja,
  simpanPeriodeId,
  STORAGE_PERIODE_ID,
} from '../lib/periodeKerja'
import { useAuth } from './AuthContext'

type PeriodeContextValue = {
  periode: PeriodeAkademik | null
  daftar: PeriodeAkademik[]
  loading: boolean
  setPeriodeId: (id: string) => void
  refresh: () => Promise<void>
}

const PeriodeContext = createContext<PeriodeContextValue | null>(null)

export function PeriodeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const authenticated = !!user
  const [daftar, setDaftar] = useState<PeriodeAkademik[]>([])
  const [periodeId, setPeriodeIdState] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await daftarPeriodeKerja()
      setDaftar(list)
      const saved = bacaPeriodeIdTersimpan()
      const valid = list.find((p) => p.id === saved)
      if (valid) {
        setPeriodeIdState(valid.id)
      } else {
        const def = list.find((p) => p.isDefault) ?? list[0] ?? null
        setPeriodeIdState(def?.id ?? null)
        if (def) simpanPeriodeId(def.id)
      }
    } catch (err) {
      console.error('Gagal memuat periode LMS', err)
      setDaftar([])
    } finally {
      setLoading(false)
    }
  }, [])

  // Muat saat mount & saat user login (Login menulis localStorage dulu)
  useEffect(() => {
    void load()
  }, [load, authenticated])

  const setPeriodeId = useCallback((id: string) => {
    setPeriodeIdState(id)
    simpanPeriodeId(id)
  }, [])

  const periode = useMemo(
    () => daftar.find((p) => p.id === periodeId) ?? null,
    [daftar, periodeId],
  )

  const value = useMemo(
    () => ({ periode, daftar, loading, setPeriodeId, refresh: load }),
    [periode, daftar, loading, setPeriodeId, load],
  )

  return <PeriodeContext.Provider value={value}>{children}</PeriodeContext.Provider>
}

export function usePeriode(): PeriodeContextValue {
  const ctx = useContext(PeriodeContext)
  if (!ctx) {
    // Fallback aman di luar provider (mis. halaman login sebelum wrap penuh)
    return {
      periode: null,
      daftar: [],
      loading: false,
      setPeriodeId: (id: string) => {
        try {
          localStorage.setItem(STORAGE_PERIODE_ID, id)
        } catch {
          /* ignore */
        }
      },
      refresh: async () => {},
    }
  }
  return ctx
}

export function usePeriodeLabel(): string {
  const { periode, loading } = usePeriode()
  if (loading) return '…'
  if (!periode) return 'Periode belum dipilih'
  return labelPeriode(periode)
}
