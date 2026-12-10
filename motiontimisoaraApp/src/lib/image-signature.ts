export type FormatPoza = 'jpeg' | 'png' | 'webp' | 'gif' | 'heif' | 'bmp' | 'tiff'

export const MESAJ_NU_E_POZA = 'Fișierul nu e o poză. Alege o poză JPG, PNG sau WebP.'

const BRANDURI_HEIF = new Set([
  'heic',
  'heix',
  'hevc',
  'hevx',
  'heim',
  'heis',
  'mif1',
  'msf1',
  'avif',
  'avis',
])

function text(octeti: Uint8Array, de: number, pana: number): string {
  return String.fromCharCode(...octeti.slice(de, pana))
}

export async function formatPoza(continut: Blob): Promise<FormatPoza | null> {
  const o = new Uint8Array(await continut.slice(0, 16).arrayBuffer())
  if (o[0] === 0xff && o[1] === 0xd8 && o[2] === 0xff) return 'jpeg'
  if (text(o, 0, 8) === '\x89PNG\r\n\x1a\n') return 'png'
  if (text(o, 0, 4) === 'RIFF' && text(o, 8, 12) === 'WEBP') return 'webp'
  if (text(o, 0, 4) === 'GIF8') return 'gif'
  if (text(o, 4, 8) === 'ftyp' && BRANDURI_HEIF.has(text(o, 8, 12))) return 'heif'
  if (text(o, 0, 2) === 'BM' && o[6] === 0 && o[7] === 0 && o[8] === 0 && o[9] === 0) return 'bmp'
  if (text(o, 0, 4) === 'II*\0' || text(o, 0, 4) === 'MM\0*') return 'tiff'
  return null
}

export class PozaNerecunoscuta extends Error {
  constructor() {
    super(MESAJ_NU_E_POZA)
    this.name = 'PozaNerecunoscuta'
  }
}

const TIPURI_VERIFICATE = new Set([
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/png',
  'image/webp',
  'image/gif',
])

export async function estePozaValida(
  continut: Blob,
  tip: string = continut.type,
): Promise<boolean> {
  if (!TIPURI_VERIFICATE.has(tip.toLowerCase())) return true
  return (await formatPoza(continut)) !== null
}

export async function asiguraPoza(continut: Blob): Promise<void> {
  if (!(await estePozaValida(continut))) throw new PozaNerecunoscuta()
}

export function mesajEroarePoza(eroare: unknown, implicit: string): string {
  return eroare instanceof PozaNerecunoscuta ? eroare.message : implicit
}
