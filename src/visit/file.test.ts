import { expect, it } from 'vitest'
import { arrange } from '../model/arrange'
import { singleRoom } from '../model/testPlans'
import { DATA_ID, fileName, visitFile, type Visit } from './file'

const template = `<head><title>Cabe Aqui</title></head><script type="application/json" id="${DATA_ID}"></script><script>app()</script>`
const visitOf = (name: string): Visit => {
  const project = { ...singleRoom(3000, 3300, 'bedroom'), name }
  return { project, rooms: arrange(project), choices: { comodo: 1 }, floor: 5 }
}
const dataIn = (html: string) => JSON.parse(html.match(/<script type="application\/json"[^>]*>(.*?)<\/script>/s)![1])

it('o arquivo leva a planta, as arrumações e a escolha', () => {
  const visit = visitOf('Meu apartamento')
  const html = visitFile(template, visit)
  expect(dataIn(html)).toEqual(JSON.parse(JSON.stringify(visit)))
  expect(html).toContain('<title>Meu apartamento · Cabe Aqui</title>')
})

it('nome com código ou com $ continua sendo só um nome', () => {
  const name = `</script><script>alert(1)</script> $& $' R$ 10 <b>`
  const html = visitFile(template, visitOf(name))
  expect(html.match(/<script/g)).toHaveLength(2)
  expect(html).not.toContain('<b>')
  expect(dataIn(html).project.name).toBe(name)
})

it('recusa uma página que não é o modelo', () => {
  expect(() => visitFile('<title>Cabe Aqui</title>', visitOf('x'))).toThrow()
})

it.each([['Meu apartamento', 'meu-apartamento.html'], ['Apê São João 32,62 m²', 'ape-sao-joao-32-62-m.html'], ['../..', 'apartamento.html']])(
  '%s é salvo como %s', (name, expected) => expect(fileName(name)).toBe(expected))
