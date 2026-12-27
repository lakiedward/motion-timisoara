export function motiCoverUrl(path: string) {
  if (!/^[\da-f-]{36}\/moti\/cover\.jpg$/.test(path)) return null
  return import.meta.env.VITE_SUPABASE_URL + '/functions/v1/moti-cover/' + path
}
