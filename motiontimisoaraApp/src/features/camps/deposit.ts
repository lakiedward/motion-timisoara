import { parseScaledDecimal } from '@/lib/pricing/offer-currency'
import { baniToRon, formatMoney } from '@/lib/money'

export { CAMP_DEPOSIT_LAUNCHED } from '../../../../supabase/functions/_shared/camp-deposit-launch'

type Draft = { depositMode?: 'OFF' | 'FIXED' | 'PERCENT'; depositInput?: string }
export function fromCamp(c: object) {
  const { deposit_mode: mode, deposit_value: value } = c as {
    deposit_mode?: Draft['depositMode']
    deposit_value?: number
  }
  return {
    depositMode: mode ?? 'OFF',
    depositInput: value ? String(mode === 'FIXED' ? baniToRon(value) : value) : '',
  }
}
export function depositFields(v: Draft) {
  const mode = v.depositMode ?? 'OFF'
  const text = v.depositInput?.trim() ?? ''
  const value =
    mode === 'OFF'
      ? 0
      : mode === 'FIXED'
        ? (parseScaledDecimal(text, 2) ?? 0)
        : /^\d{1,2}$/.test(text)
          ? Number(text)
          : 0
  return { deposit_mode: mode, deposit_value: value }
}
export function depositLabel(v: Draft, currency: string) {
  const { deposit_mode: mode, deposit_value: value } = depositFields(v)
  return mode === 'FIXED'
    ? formatMoney(value, currency)
    : mode === 'PERCENT'
      ? value + '%'
      : 'Fără avans'
}
export function depositError(v: Draft, rates: number[]) {
  const { deposit_mode: mode, deposit_value: value } = depositFields(v)
  if (mode === 'OFF') return
  if (!value || value < 0 || !Number.isSafeInteger(value))
    return mode === 'FIXED'
      ? 'Introdu o sumă pozitivă cu cel mult două zecimale.'
      : 'Introdu un procent întreg între 1 și 99.'
  const paid = rates.filter((x) => x > 0)
  if (!paid.length) return 'Adaugă un tarif pozitiv sau dezactivează avansul.'
  if (
    paid.some((price) => {
      const amount = mode === 'FIXED' ? value : Math.round((price * value) / 100)
      return amount <= 0 || amount >= price
    })
  )
    return 'Avansul trebuie să fie pozitiv și mai mic decât fiecare tarif cu plată.'
}
