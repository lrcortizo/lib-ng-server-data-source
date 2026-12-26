export interface Sort {
  field: string
  direction: 'asc' | 'desc'
}

export interface PageRequest<F = unknown> {
  /** Page number, starting at 0. */
  page: number
  size: number
  sort?: Sort
  filter?: F
}

/** Page returned by the server. It is compatible with the `Page` of Spring Data. */
export interface Page<T> {
  content: T[]
  /** Whether there are no more pages. */
  last: boolean
  /** Number of items in all the pages. */
  totalElements: number
}
