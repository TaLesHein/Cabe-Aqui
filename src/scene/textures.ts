import * as THREE from 'three'

/** Sorteio com semente: o piso sai igual em toda abertura do site. */
export function seededRandom(seed: number) {
  let s = seed
  return () => {
    s = (s + 1831565813) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Piso de tábuas desenhado em canvas, como nos simuladores originais. */
export function woodFloorTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const planks = 6
  const plank = size / planks
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(11)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < planks; i++) {
    const tone = (random() - 0.5) * 0.16
    g.fillStyle = tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(0,0,0,${-tone})`
    g.fillRect(i * plank, 0, plank, size)
    for (let k = 0; k < 16; k++) {
      g.strokeStyle = `rgba(0,0,0,${0.03 + random() * 0.05})`
      g.beginPath()
      const x = i * plank + random() * plank
      g.moveTo(x, 0)
      g.lineTo(x + (random() - 0.5) * 8, size)
      g.stroke()
    }
    g.fillStyle = 'rgba(0,0,0,.28)'
    g.fillRect(i * plank, 0, 1.6, size)
    g.fillStyle = 'rgba(0,0,0,.16)'
    g.fillRect(i * plank, Math.floor(random() * size), plank, 1.6)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Uma peça de porcelanato com rejunte; repetida, forma o piso frio. */
export function tileFloorTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(7)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < 260; i++) {
    g.fillStyle = random() > 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.025)'
    g.fillRect(random() * size, random() * size, 4 + random() * 26, 2 + random() * 6)
  }
  g.strokeStyle = 'rgba(70,64,58,.55)'
  g.lineWidth = 3
  g.strokeRect(0, 0, size, size)

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}

/** Veio de madeira na vertical, para os planejados. */
export function woodGrainTexture(color: string): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const g = canvas.getContext('2d')!
  const random = seededRandom(23)

  g.fillStyle = color
  g.fillRect(0, 0, size, size)
  for (let i = 0; i < 90; i++) {
    g.strokeStyle = random() > 0.4 ? `rgba(70,40,15,${0.04 + random() * 0.1})` : 'rgba(255,240,215,.08)'
    g.lineWidth = 0.6 + random() * 2
    const x = random() * size
    g.beginPath()
    g.moveTo(x, 0)
    g.bezierCurveTo(x + (random() - 0.5) * 14, size / 3, x + (random() - 0.5) * 14, (size * 2) / 3, x + (random() - 0.5) * 6, size)
    g.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
