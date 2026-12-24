import { useEffect, useRef, useState } from 'react'
import { saveWork } from './database'
import type { Work } from './work'

/**
 * Tempo mínimo entre duas gravações, em ms: um arraste muda o desenho dezenas de vezes por segundo.
 * Conta da última gravação, e não da última mudança, senão quem desenha sem parar nunca guardaria.
 */
const INTERVAL = 200

/** Guarda o projeto sozinho a cada mudança. Devolve se a última gravação falhou. */
export function useAutosave(work: Work | null): boolean {
  const [failed, setFailed] = useState(false)
  const lastWrite = useRef(0)

  useEffect(() => {
    if (!work) return
    let isWritten = false
    const write = () => {
      if (isWritten) return
      isWritten = true
      lastWrite.current = Date.now()
      saveWork({ ...work, savedAt: Date.now() }).then(() => setFailed(false), () => setFailed(true))
    }
    // Trocar de aplicativo ou fechar a aba não espera o relógio. No fechamento o navegador pode não terminar a gravação.
    const onHide = () => document.visibilityState === 'hidden' && write()
    const timer = setTimeout(write, Math.max(0, lastWrite.current + INTERVAL - Date.now()))
    document.addEventListener('visibilitychange', onHide)
    addEventListener('pagehide', write)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onHide)
      removeEventListener('pagehide', write)
    }
  }, [work])

  return failed && work !== null
}
