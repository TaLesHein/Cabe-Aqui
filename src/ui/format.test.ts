import { expect, it } from 'vitest'
import { formatNumber, parseMeters } from './format'

it.each([['3,56', 3560], ['3.56', 3560], [' 2 ', 2000], ['2,4', 2400], ['4,15 m', 4150], ['1,055', 1055]])(
  'lê "%s"',
  (text, mm) => expect(parseMeters(text)).toBe(mm),
)
it.each(['', 'abc', '3,5,6', '-2', '0,1', '356', '99'])('recusa "%s"', (text) => expect(parseMeters(text)).toBeNull())
it('lê o que ele mesmo escreve', () => expect(parseMeters(formatNumber(3560))).toBe(3560))
