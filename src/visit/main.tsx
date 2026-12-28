import { createRoot } from 'react-dom/client'
import { useMemo, useState } from 'react'
import { furnish } from '../model/arrange'
import '../styles.css'
import { useViewer } from '../store'
import { ApartmentView } from '../ui/ApartmentView'
import { DATA_ID, type Visit } from './file'

/** A página do arquivo baixado: só o apartamento, sem enviar nem corrigir planta. */
function VisitPage({ visit }: { visit: Visit }) {
  const { project, rooms } = visit
  const [choices, setChoices] = useState(visit.choices)
  const furnished = useMemo(
    () => (rooms.length > 0 ? furnish(project, rooms, choices) : { project, leftOut: [] }),
    [project, rooms, choices],
  )
  return (
    <ApartmentView
      {...furnished}
      rooms={rooms}
      choices={choices}
      onLayout={(room, chosen) => setChoices((c) => ({ ...c, [room]: chosen }))}
    />
  )
}

const visit = JSON.parse(document.getElementById(DATA_ID)!.textContent!) as Visit
useViewer.getState().setFloor(visit.floor)
createRoot(document.getElementById('root')!).render(<VisitPage visit={visit} />)
