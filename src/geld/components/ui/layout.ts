import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

// Breedte van het Geld-gebied: vanaf 1024px de desktopweergave (kolommen, tabs bovenaan, sheets als zijpaneel)
export const GELD_WIDE = 1024
export const GeldWideContext = createContext(false)
export const useGeldWide = () => useContext(GeldWideContext)

// Callback-ref: meet het element dat nu gemount is (laadscherm → pagina wisselt van element)
export function useMeasureWide() {
  const [wide, setWide] = useState(() => typeof window !== 'undefined' && window.innerWidth >= GELD_WIDE)
  const ro = useRef<ResizeObserver | null>(null)
  const ref = useCallback((el: HTMLDivElement | null) => {
    ro.current?.disconnect()
    ro.current = null
    if (!el) return
    ro.current = new ResizeObserver(([e]) => { if (e.contentRect.width > 0) setWide(e.contentRect.width >= GELD_WIDE) })
    ro.current.observe(el)
  }, [])
  useEffect(() => () => ro.current?.disconnect(), [])
  return [ref, wide] as const
}
