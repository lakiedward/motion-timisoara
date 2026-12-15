import { supabase } from '@/lib/supabase'

export interface CreateOwnClubInput {
  clubName: string
  phone: string
  companyCui: string
  clubCity?: string
  sportIds?: string[]
}

export interface CreateOwnClubResult {
  clubId: string
  clubName: string
  companyVerified: boolean
}

export class CreateOwnClubError extends Error {
  readonly code: string | null

  constructor(message: string, code: string | null) {
    super(message)
    this.name = 'CreateOwnClubError'
    this.code = code
  }
}

const FALLBACK = 'Nu am putut crea clubul. Încearcă din nou.'

const MESSAGES: Record<string, string> = {
  UNAUTHORIZED: 'Sesiunea a expirat. Autentifică-te din nou.',
  INVALID_REQUEST: 'Verifică datele clubului.',
  PROFILE_NOT_FOUND: 'Contul tău nu a fost găsit.',
  PROFILE_DISABLED: 'Contul tău este dezactivat.',
  ROLE_NOT_ELIGIBLE: 'Doar un cont de antrenor își poate crea clubul propriu.',
  CLUB_ALREADY_OWNED: 'Contul tău are deja un club.',
  CUI_NOT_FOUND: 'CUI-ul nu apare în registrul ANAF.',
  CUI_DEREGISTERED: 'Firma cu acest CUI este radiată.',
  CUI_INACTIVE: 'Firma cu acest CUI este inactivă la ANAF.',
}

async function readFailure(error: unknown): Promise<CreateOwnClubError> {
  const context = (error as { context?: Response })?.context
  const body =
    context && typeof context.json === 'function' ? await context.json().catch(() => null) : null
  const code = typeof body?.code === 'string' ? body.code : null
  const message =
    (code && MESSAGES[code]) || (typeof body?.error === 'string' ? body.error : null) || FALLBACK
  return new CreateOwnClubError(message, code)
}

export async function createOwnClub(input: CreateOwnClubInput): Promise<CreateOwnClubResult> {
  const body: CreateOwnClubInput = {
    clubName: input.clubName,
    phone: input.phone,
    companyCui: input.companyCui,
  }
  if (input.clubCity) body.clubCity = input.clubCity
  if (input.sportIds?.length) body.sportIds = input.sportIds
  let response: Awaited<ReturnType<typeof supabase.functions.invoke>>
  try {
    response = await supabase.functions.invoke('create-own-club', { body })
  } catch {
    throw new CreateOwnClubError(FALLBACK, null)
  }
  if (response.error) throw await readFailure(response.error)
  const data = response.data as Partial<CreateOwnClubResult> | null
  if (!data || typeof data.clubId !== 'string' || typeof data.clubName !== 'string') {
    throw new CreateOwnClubError(FALLBACK, null)
  }
  return {
    clubId: data.clubId,
    clubName: data.clubName,
    companyVerified: data.companyVerified === true,
  }
}
