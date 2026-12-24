/** Desenhos de 24 × 24, só com traço, para seguirem a cor do botão. */
const PATHS = {
  select: 'M6 3l12 9-6 1 3.5 6.5-2.5 1.3L9.6 14 6 18z',
  wall: 'M3 6h18v12H3zM3 12h18M9 6v6M15 12v6',
  door: 'M4 20h16M6 20V4M6 4a14 14 0 0 1 14 16',
  'sliding-door': 'M3 4h18v16H3zM12 4v16M7 12h2M15 12h2',
  window: 'M5 4h14v14H5zM12 4v14M5 11h14M3 21h18',
  room: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M12 10v4M10 12h4',
  erase: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  fit: 'M4 12h16M4 8v8M20 8v8',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10H9',
  redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h5',
  panel: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
