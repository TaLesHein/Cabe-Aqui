import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Bounds } from '../model/geometry'
import { useViewer } from '../store'
import { centerInMeters, isLightDevice } from './units'

const DAY = {
  sky: '#bcd9f2', hemiSky: '#dfeaff', hemiGround: '#9a8f84', hemi: 0.5,
  sun: '#fff1d6', sunIntensity: 2.3, environment: 0.3, exposure: 1,
}
const NIGHT = {
  sky: '#0c1222', hemiSky: '#2a3866', hemiGround: '#1a1612', hemi: 0.16,
  sun: '#7f9cff', sunIntensity: 0.35, environment: 0.06, exposure: 1.15,
}

/** Com teto, o sol só entra pelas janelas; isto imita a luz que rebate nas paredes claras. */
const INDOOR_BOOST = { day: 2.2, night: 8 }

/** Onde a neblina começa e onde cobre tudo, em metros. Do alto se vê mais longe. */
const CITY_FOG = [110, 380] as const
const PLAIN_FOG = [45, 130] as const

const SHADOW_MAP = isLightDevice ? 1024 : 2048

export function Lights({ bounds }: { bounds: Bounds }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const night = useViewer((s) => s.night)
  const surroundings = useViewer((s) => s.surroundings)
  const shadows = useViewer((s) => s.shadows)
  const light = night ? NIGHT : DAY
  const hasCeiling = useViewer((s) => s.ceiling)
  const boost = hasCeiling ? INDOOR_BOOST[night ? 'night' : 'day'] : 1
  const [cx, cz] = centerInMeters(bounds)

  const target = useMemo(() => {
    const object = new THREE.Object3D()
    object.position.set(cx, 0, cz)
    return object
  }, [cx, cz])

  // Reflexo ambiente suave, gerado uma vez a partir de uma sala genérica.
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const environment = generator.fromScene(room, 0.04)
    scene.environment = environment.texture
    room.dispose()
    generator.dispose()
    return () => {
      scene.environment = null
      environment.dispose()
    }
  }, [gl, scene])

  useEffect(() => {
    scene.environmentIntensity = light.environment
    gl.toneMappingExposure = light.exposure
  }, [gl, scene, light])

  return (
    <>
      <color attach="background" args={[light.sky]} />
      <fog attach="fog" args={[light.sky, ...(surroundings ? CITY_FOG : PLAIN_FOG)]} />
      <hemisphereLight args={[light.hemiSky, light.hemiGround]} intensity={light.hemi * boost} />
      <primitive object={target} />
      <directionalLight
        position={[cx - 5, 11, cz + 9]}
        target={target}
        color={light.sun}
        intensity={light.sunIntensity}
        castShadow={shadows}
        shadow-mapSize={[SHADOW_MAP, SHADOW_MAP]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
        shadow-radius={3}
      >
        <orthographicCamera attach="shadow-camera" args={[-7, 7, 7, -7, 2, 40]} />
      </directionalLight>
    </>
  )
}
