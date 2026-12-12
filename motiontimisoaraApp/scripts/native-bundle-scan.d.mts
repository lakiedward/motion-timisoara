export interface ForbiddenHit {
  label: string
  match: string
  excerpt: string
}

export declare function findForbidden(text: string): ForbiddenHit[]
