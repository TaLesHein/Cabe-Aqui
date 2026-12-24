import { useState } from 'react'
import apartamento32 from './data/apartamento-32m2.json'
import apartamento38 from './data/apartamento-38m2.json'
import { projectSchema, type Project } from './model/schema'
import { Viewer } from './scene/Viewer'
import { useViewer } from './store'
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
      <div className="hud">
        <b>Órbita</b>
        <span className="mouse"> · arraste = girar · scroll = zoom · botão direito = mover</span>
        <span className="touch"> · 1 dedo = girar · 2 dedos = zoom/mover</span>
      </div>
    </>
  )
}
