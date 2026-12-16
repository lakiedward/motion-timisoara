const AVERAGE = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

export function averageLabel(value: number) {
  return AVERAGE.format(value)
}
