import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { useViewer } from '../store'
import { isLightDevice } from './units'

const MIN_RATIO = isLightDevice ? 0.55 : 0.75
const MAX_RATIO = Math.min(devicePixelRatio, isLightDevice ? 1.25 : 1.5)
const SLOW_FRAME_MS = 26
const FAST_FRAME_MS = 15
const FRAMES_BETWEEN_CHECKS = 40
const SHADOW_FRAMES_AFTER_CHANGE = 4

let shadowFrames = SHADOW_FRAMES_AFTER_CHANGE

/** Pede uma nova sombra no próximo quadro; quem anima algo, como as portas, chama a cada quadro. */
export function refreshShadows() {
  shadowFrames = Math.max(shadowFrames, 1)
}

/**
 * O que mantém o FPS, igual aos simuladores originais:
 * - a resolução cai quando os quadros atrasam e volta quando sobra folga;
 * - a sombra só é recalculada quando algo muda, não em todo quadro.
 */
export function Performance() {
  const gl = useThree((s) => s.gl)
  const setDpr = useThree((s) => s.setDpr)
  const frame = useRef({ count: 0, average: 16, ratio: MAX_RATIO })

  useEffect(() => {
    gl.shadowMap.autoUpdate = false
    setDpr(frame.current.ratio)
    return useViewer.subscribe(() => {
      shadowFrames = SHADOW_FRAMES_AFTER_CHANGE
    })
  }, [gl, setDpr])

  useFrame((_, delta) => {
    const f = frame.current
    f.average += (Math.min(delta * 1000, 100) - f.average) * 0.06
    f.count++

    if (f.count % FRAMES_BETWEEN_CHECKS === 0) {
      let ratio = f.ratio
      if (f.average > SLOW_FRAME_MS) ratio = Math.max(MIN_RATIO, ratio - 0.15)
      else if (f.average < FAST_FRAME_MS) ratio = Math.min(MAX_RATIO, ratio + 0.1)
      if (ratio !== f.ratio) {
        f.ratio = ratio
        setDpr(ratio)
      }
    }

    if (f.count % 10 === 0) refreshShadows()
    if (shadowFrames > 0) {
      gl.shadowMap.needsUpdate = true
      shadowFrames--
    }
  })

  return null
}
