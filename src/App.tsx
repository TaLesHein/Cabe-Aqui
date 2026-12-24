import { lazy, Suspense, useMemo, useState } from 'react'
import apartamento32 from './data/apartamento-32m2.json'
import apartamento38 from './data/apartamento-38m2.json'
import { arrange, furnish, type RoomLayouts } from './model/arrange'
import { projectSchema, type Project } from './model/schema'
import { useViewer } from './store'
import { blankDraft, CheckScreen, newDraft, type Draft } from './ui/CheckScreen'
import { Hud } from './ui/Hud'
import { Joystick, WalkArrows } from './ui/Joystick'
import { Panel } from './ui/Panel'
import { UploadScreen } from './ui/UploadScreen'

// O 3D é a parte pesada do site: só é baixado quando a pessoa vai vê-lo.
const Viewer = lazy(() => import('./scene/Viewer').then((m) => ({ default: m.Viewer })))

const examples = [apartamento32, apartamento38].map((data) => projectSchema.parse(data))

type View = {
  name: 'view'
  project: Project
  example: boolean
  /** As arrumações possíveis de cada cômodo e a que a pessoa escolheu; vazio quando a planta já vem mobiliada. */
  rooms: RoomLayouts[]
  choices: Record<string, number>
}
type Screen = { name: 'upload' } | { name: 'check' } | { name: 'arranging' } | View

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'upload' })
  const [draft, setDraft] = useState<Draft | null>(null)
  const resetView = useViewer((s) => s.resetView)

  const view = (project: Project, example: boolean) => {
    resetView()
    const isFurnished = project.furniture.length > 0
    const open = () => setScreen({ name: 'view', project, example, rooms: isFurnished ? [] : arrange(project), choices: {} })
    if (isFurnished) return open()
    // Arrumar trava a tela por um instante. A espera deixa o aviso aparecer antes.
    setScreen({ name: 'arranging' })
    setTimeout(open, 50)
  }
  const startOver = () => {
    if (draft) URL.revokeObjectURL(draft.image.url)
    setDraft(null)
    setScreen({ name: 'upload' })
  }

  const shown = screen.name === 'view' ? screen : null
  const furnished = useMemo(
    () => shown && (shown.rooms.length > 0 ? furnish(shown.project, shown.rooms, shown.choices) : { project: shown.project, leftOut: [] }),
    [shown],
  )

  if (screen.name === 'arranging') return <p className="loading" role="status">Arrumando os móveis…</p>
  if (screen.name === 'check' && draft) {
    return <CheckScreen draft={draft} onChange={setDraft} onBack={startOver} onConfirm={(p) => view(p, false)} />
  }
  if (screen.name === 'view' && furnished) {
    const { example, rooms, choices } = screen
    const { project, leftOut } = furnished
    return (
      <>
        <Suspense fallback={<p className="loading" role="status">Montando o apartamento…</p>}>
          <Viewer project={project} />
        </Suspense>
        <Panel
          examples={example ? examples : []}
          project={project}
          leftOut={leftOut}
          layouts={rooms.map(({ room, layouts }) => ({ room, chosen: choices[room] ?? 0, count: layouts.length }))}
          onLayout={(room, chosen) =>
            setScreen((s) => (s.name === 'view' ? { ...s, choices: { ...s.choices, [room]: chosen } } : s))}
          onSelect={(p) => p !== project && view(p, true)}
          onCheck={example ? undefined : () => setScreen({ name: 'check' })}
          onUpload={startOver}
        />
        <Joystick />
        <WalkArrows />
        <Hud />
      </>
    )
  }
  return (
    <UploadScreen
      examples={examples}
      onExample={(p) => view(p, true)}
      onDraw={(image) => {
        setDraft(blankDraft(image))
        setScreen({ name: 'check' })
      }}
      onRead={(image, reading) => {
        setDraft(newDraft(image, reading))
        setScreen({ name: 'check' })
      }}
    />
  )
}
