import { beforeEach, expect, test, vi } from 'vitest'

import { supabase } from '@/lib/supabase'
import { CreateOwnClubError, createOwnClub } from './own-club'

vi.mock('@/lib/supabase', () => ({
  supabase: { functions: { invoke: vi.fn() } },
}))

const invoke = vi.mocked(supabase.functions.invoke)

function failure(status: number, body: unknown) {
  return {
    data: null,
    error: { message: 'non-2xx', context: new Response(JSON.stringify(body), { status }) },
  } as never
}

beforeEach(() => {
  invoke.mockReset()
})

test('creates the club with only the fields the coach filled in', async () => {
  invoke.mockResolvedValue({
    data: { clubId: 'club-1', clubName: 'Triatlon Team', companyVerified: true },
    error: null,
  } as never)
  await expect(
    createOwnClub({ clubName: 'Triatlon Team', phone: '0722000000', companyCui: '18547290' }),
  ).resolves.toEqual({ clubId: 'club-1', clubName: 'Triatlon Team', companyVerified: true })
  expect(invoke).toHaveBeenCalledWith('create-own-club', {
    body: { clubName: 'Triatlon Team', phone: '0722000000', companyCui: '18547290' },
  })
})

test('sends the city and sports when present', async () => {
  invoke.mockResolvedValue({
    data: { clubId: 'club-1', clubName: 'T', companyVerified: false },
    error: null,
  } as never)
  await createOwnClub({
    clubName: 'T',
    phone: '0722000000',
    companyCui: '18547290',
    clubCity: 'Timișoara',
    sportIds: ['s1'],
  })
  expect(invoke.mock.calls[0][1]).toEqual({
    body: {
      clubName: 'T',
      phone: '0722000000',
      companyCui: '18547290',
      clubCity: 'Timișoara',
      sportIds: ['s1'],
    },
  })
})

test.each([
  [409, 'CLUB_ALREADY_OWNED', 'Contul tău are deja un club.'],
  [422, 'CUI_NOT_FOUND', 'CUI-ul nu apare în registrul ANAF.'],
  [422, 'CUI_DEREGISTERED', 'Firma cu acest CUI este radiată.'],
  [422, 'CUI_INACTIVE', 'Firma cu acest CUI este inactivă la ANAF.'],
])('a %i %s answer becomes a Romanian error with its code', async (status, code, message) => {
  invoke.mockResolvedValue(failure(status, { code, error: 'server text' }))
  const error = await createOwnClub({
    clubName: 'T',
    phone: '0722000000',
    companyCui: '18547290',
  }).catch((caught: unknown) => caught)
  expect(error).toBeInstanceOf(CreateOwnClubError)
  expect(error).toMatchObject({ code, message })
})

test('an unknown failure or a network error gives the generic message', async () => {
  invoke.mockResolvedValueOnce(failure(500, null))
  await expect(
    createOwnClub({ clubName: 'T', phone: '0722000000', companyCui: '18547290' }),
  ).rejects.toThrow('Nu am putut crea clubul. Încearcă din nou.')
  invoke.mockRejectedValueOnce(new Error('offline'))
  await expect(
    createOwnClub({ clubName: 'T', phone: '0722000000', companyCui: '18547290' }),
  ).rejects.toThrow('Nu am putut crea clubul. Încearcă din nou.')
})
