import { Canvas } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { projectBounds } from '../model/geometry'
import type { Project } from '../model/schema'
import { useViewer } from '../store'
import { Apartment } from './Apartment'
import { DimensionLabels } from './DimensionLabels'
import { Lights } from './Lights'
import { Openings } from './Openings'
import { OrbitCamera } from './OrbitCamera'
import { Performance } from './Performance'
import { isLightDevice, toMeters } from './units'

export function Viewer({ project }: { project: Project }) {
  const showDimensions = useViewer((s) => s.dimensions)
  const bounds = useMemo(() => projectBounds(project), [project])

  return (
    <div className="view">
      <Canvas
        shadows={{ type: isLightDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap }}
        gl={{ antialias: !isLightDevice, powerPreference: 'high-performance' }}
        camera={{ fov: 45, near: 0.1, far: 300 }}
        dpr={1}
      >
        <Lights bounds={bounds} />
        <Apartment project={project} />
        <Openings key={project.name} project={project} />
        {showDimensions && <DimensionLabels project={project} />}
        <OrbitCamera bounds={bounds} wallHeight={toMeters(project.ceilingHeight)} />
        <Performance />
      </Canvas>
    </div>
  )
}
