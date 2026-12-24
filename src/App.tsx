import dormitorio from './data/dormitorio01.json'
import { projectSchema } from './model/schema'
import { Viewer } from './scene/Viewer'
import { Panel } from './ui/Panel'

const project = projectSchema.parse(dormitorio)

export function App() {
  return (
    <>
      <Viewer project={project} />
      <Panel project={project} />
      <div className="hud">
        <b>Órbita</b>
        <span className="mouse"> · arraste = girar · scroll = zoom · botão direito = mover</span>
        <span className="touch"> · 1 dedo = girar · 2 dedos = zoom/mover</span>
      </div>
    </>
  )
}
