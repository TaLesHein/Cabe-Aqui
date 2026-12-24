import { lazy, Suspense, type ComponentProps } from 'react'
import type { RoomLayouts } from '../model/arrange'
import { Hud } from './Hud'
import { Joystick, WalkArrows } from './Joystick'
import { Panel } from './Panel'

// O 3D é a parte pesada do site: só é baixado quando a pessoa vai vê-lo.
const Viewer = lazy(() => import('../scene/Viewer').then((m) => ({ default: m.Viewer })))

type Props = Omit<ComponentProps<typeof Panel>, 'layouts'> & {
  /** As arrumações possíveis de cada cômodo e a que está à mostra. */
  rooms: RoomLayouts[]
  choices: Record<string, number>
}

/** O apartamento em 3D com o painel e os controles. É a mesma tela no site e no arquivo baixado. */
export function ApartmentView({ rooms, choices, ...panel }: Props) {
  return (
    <>
      <Suspense fallback={<p className="loading" role="status">Montando o apartamento…</p>}>
        <Viewer project={panel.project} />
      </Suspense>
      <Panel
        {...panel}
        layouts={rooms.map(({ room, layouts }) => ({ room, chosen: choices[room] ?? 0, count: layouts.length }))}
      />
      <Joystick />
      <WalkArrows />
      <Hud />
    </>
  )
}
