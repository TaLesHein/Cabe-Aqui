import { expect, it } from 'vitest'
import { formatNumber, parseMeters } from './format'

it.each([['3,56', 3560], ['3.56', 3560], [' 2 ', 2000], ['2,4', 2400], ['4,15 m', 4150], ['1,055', 1055],
  ['270', 2700], ['356', 3560], ['99', 990], ['3560', 3560], ['270 cm', 2700], ['2700mm', 2700]])(
  'lê "%s"',
  (text, mm) => expect(parseMeters(text)).toBe(mm),
)
it.each(['', 'abc', '3,5,6', '-2', '0,1', '35600', '2 km', '270,5'])('recusa "%s"', (text) => expect(parseMeters(text)).toBeNull())
it('respeita os limites do campo', () => {
  expect(parseMeters('15', 40, 500)).toBe(150)
  expect(parseMeters('9', 500)).toBe(9000)
  expect(parseMeters('2,7', 40, 500)).toBeNull()
})
it('lê o que ele mesmo escreve', () => expect(parseMeters(formatNumber(3560))).toBe(3560))
