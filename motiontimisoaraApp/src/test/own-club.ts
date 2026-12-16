export const withoutOwnedClub = {
  ownedClubQueryKey: (userId: string | null | undefined) => ['owned-club', userId ?? null],
  useOwnedClub: () => ({ ownedClub: null, loading: false, error: false, refetch: () => {} }),
  useActingAs: () => ({ view: null, canSwitch: false, ownedClubId: null, clubAs: undefined }),
}
