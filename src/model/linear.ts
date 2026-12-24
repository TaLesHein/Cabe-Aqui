/** Resolve A·x = b por eliminação de Gauss com troca de linhas. Null se não houver solução única. */
export function solveLinear(matrix: number[][], values: number[]): number[] | null {
  const n = values.length
  const rows = matrix.map((row, i) => [...row, values[i]])
  for (let c = 0; c < n; c++) {
    let pivot = c
    for (let r = c + 1; r < n; r++) if (Math.abs(rows[r][c]) > Math.abs(rows[pivot][c])) pivot = r
    if (Math.abs(rows[pivot][c]) < 1e-12) return null
    ;[rows[c], rows[pivot]] = [rows[pivot], rows[c]]
    for (let r = c + 1; r < n; r++) {
      const factor = rows[r][c] / rows[c][c]
      for (let k = c; k <= n; k++) rows[r][k] -= factor * rows[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r--) {
    let sum = rows[r][n]
    for (let k = r + 1; k < n; k++) sum -= rows[r][k] * x[k]
    x[r] = sum / rows[r][r]
  }
  return x
}
