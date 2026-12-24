import { useState } from 'react'
import { measureDimension } from '../model/geometry'
import type { Project } from '../model/schema'
import { useViewer, type Settings } from '../store'
import { formatMeters } from './format'

const TOGGLES: { key: keyof Settings; label: string }[] = [
  { key: 'night', label: 'Modo noturno' },
  { key: 'ceiling', label: 'Mostrar teto' },
  { key: 'dimensions', label: 'Mostrar cotas no piso' },
  { key: 'shadows', label: 'Sombras suaves' },
]

export function Panel({ project }: { project: Project }) {
  const [open, setOpen] = useState(innerWidth >= 700)
  const viewer = useViewer()

  const showOverview = () => {
    viewer.goToOverview()
    if (innerWidth < 700) setOpen(false)
  }

  return (
    <>
      <button className="panel-button" aria-expanded={open} aria-controls="panel" onClick={() => setOpen(!open)}>
        ☰ Painel
      </button>
      <aside id="panel" className={open ? 'panel' : 'panel closed'} inert={!open}>
        <h1>{project.name}</h1>

        <h2>Câmera</h2>
        <button className="btn" onClick={showOverview}>
          Visão geral
        </button>

        <h2>Ambiente</h2>
        {TOGGLES.map(({ key, label }) => (
          <label className="toggle" key={key}>
            <span>{label}</span>
            <input
              type="checkbox"
              checked={viewer[key]}
              onChange={(e) => viewer.set({ [key]: e.target.checked })}
            />
          </label>
        ))}

        <h2>Medidas livres</h2>
        <table className="legend">
          <thead>
            <tr>
              <th>Entre paredes</th>
              <th>Planta</th>
              <th>Modelo</th>
            </tr>
          </thead>
          <tbody>
            {project.dimensions.map((d) => {
              const measured = measureDimension(project, d)
              return (
                <tr key={d.between.join()}>
                  <td>{d.between.join(' e ')}</td>
                  <td>{formatMeters(d.value)}</td>
                  <td>{measured === null ? '–' : formatMeters(measured)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </aside>
    </>
  )
}
