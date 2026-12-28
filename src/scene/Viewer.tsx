import { Canvas } from '@react-three/fiber'
import { useMemo } from 'react'
import * as THREE from 'three'
import { projectBounds } from '../model/geometry'
import type { Project } from '../model/schema'
import { useViewer } from '../store'
import { Apartment } from './Apartment'
import { CameraRig } from './CameraRig'
import { DimensionLabels } from './DimensionLabels'
import { EntranceMarker } from './EntranceMarker'
import { FurnitureMeshes } from './FurnitureMeshes'
import { Lights } from './Lights'
import { Openings } from './Openings'
import { Performance } from './Performance'
import { Surroundings } from './Surroundings'
import { isLightDevice } from './units'

export function Viewer({ project }: { project: Project }) {
  const showDimensions = useViewer((s) => s.dimensions && s.mode === 'orbit')
  const showFurniture = useViewer((s) => s.furniture)
  const bounds = useMemo(() => projectBounds(project), [project])

  return (
    <div className="view">
      <Canvas
        shadows={{ type: isLightDevice ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap }}
        gl={{ antialias: !isLightDevice, powerPreference: 'high-performance' }}
        camera={{ fov: 45, near: 0.05, far: 900 }}
        dpr={1}
      >
        <Lights bounds={bounds} />
        <Apartment project={project} />
        <Surroundings project={project} />
        {showFurniture && <FurnitureMeshes project={project} />}
        <EntranceMarker project={project} />
        <Openings key={project.name} project={project} />
        {showDimensions && <DimensionLabels project={project} />}
        <CameraRig project={project} />
        <Performance />
      </Canvas>
    </div>
  )
}
