export const kinds = { save_camp: 'Tabără', save_course: 'Curs', save_activity: 'Activitate' }
export type Tool = keyof typeof kinds
export function valid(file: File, pdf: boolean) {
  return (
    file.size > 0 &&
    file.size <= (pdf ? 10 : 8) * 1024 * 1024 &&
    (pdf
      ? file.type === 'application/pdf' && /\.pdf$/i.test(file.name)
      : ['image/jpeg', 'image/png', 'image/webp'].includes(file.type) &&
        /\.(jpe?g|png|webp)$/i.test(file.name))
  )
}
