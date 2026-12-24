import { lazy, Suspense, useState } from 'react'
import apartamento32 from './data/apartamento-32m2.json'
import apartamento38 from './data/apartamento-38m2.json'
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

type Screen = { name: 'upload' } | { name: 'check' } | { name: 'view'; project: Project; example: boolean }

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'upload' })
  const [draft, setDraft] = useState<Draft | null>(null)
  const resetView = useViewer((s) => s.resetView)

  const view = (project: Project, example: boolean) => {
    resetView()
    setScreen({ name: 'view', project, example })
  }
  const startOver = () => {
    if (draft) URL.revokeObjectURL(draft.image.url)
    setDraft(null)
    setScreen({ name: 'upload' })
  }

  if (screen.name === 'check' && draft) {
    return <CheckScreen draft={draft} onChange={setDraft} onBack={startOver} onConfirm={(p) => view(p, false)} />
  }
  if (screen.name === 'view') {
    const { project, example } = screen
    return (
      <>
        <Suspense fallback={<p className="loading" role="status">Montando o apartamento…</p>}>
          <Viewer project={project} />
        </Suspense>
        <Panel
          examples={example ? examples : []}
          project={project}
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
