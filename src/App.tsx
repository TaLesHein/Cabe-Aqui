import { useState } from 'react'
import apartamento32 from './data/apartamento-32m2.json'
import apartamento38 from './data/apartamento-38m2.json'
import { projectSchema, type Project } from './model/schema'
import { Viewer } from './scene/Viewer'
import { useViewer } from './store'
import { Hud } from './ui/Hud'
import { Joystick } from './ui/Joystick'
import { Panel } from './ui/Panel'

const projects = [apartamento32, apartamento38].map((data) => projectSchema.parse(data))

export function App() {
  const [project, setProject] = useState(projects[0])
  const resetView = useViewer((s) => s.resetView)

  const select = (next: Project) => {
    if (next === project) return
    resetView()
    setProject(next)
  }

  return (
    <>
      <Viewer project={project} />
      <Panel projects={projects} project={project} onSelect={select} />
      <Joystick />
      <Hud />
    </>
  )
}
