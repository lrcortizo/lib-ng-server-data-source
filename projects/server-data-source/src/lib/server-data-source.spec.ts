import { CollectionViewer, ListRange } from '@angular/cdk/collections'
import { effect, signal } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { BehaviorSubject, EMPTY, Observable, of, Subject, throwError } from 'rxjs'
import { Page, PageRequest } from './page'
import { ServerDataSource, ServerDataSourceOptions } from './server-data-source'

interface User {
  id: number
  name: string
}

const PAGE_SIZE = 10

/** Server with users that can be sorted, filtered and deleted. */
class FakeServer {
  users: User[]

  requests: PageRequest<string>[] = []

  constructor(total: number) {
    this.users = Array.from({ length: total }, (_, id) => ({ id, name: `User ${id}` }))
  }

  load = (request: PageRequest<string>): Observable<Page<User>> => {
    this.requests.push(request)
    return of(this.getPage(request))
  }

  getPage({ page, size, sort, filter }: PageRequest<string>): Page<User> {
    const users = this.users.filter((user) => user.name.includes(filter ?? ''))
    if (sort?.direction === 'desc') {
      users.reverse()
    }
    const end = (page + 1) * size
    return { content: users.slice(page * size, end), last: end >= users.length, totalElements: users.length }
  }

  get pages(): number[] {
    return this.requests.map(({ page }) => page)
  }
}

describe('ServerDataSource', () => {
  let server: FakeServer
  let viewer: CollectionViewer & { viewChange: Subject<ListRange> }

  const create = (options: Partial<ServerDataSourceOptions<User, string>> = {}) =>
    new ServerDataSource<User, string>({
      load: server.load,
      trackBy: ({ id }) => id,
      pageSize: PAGE_SIZE,
      ...options,
    })

  const ids = (dataSource: ServerDataSource<User, string>) => dataSource.items().map(({ id }) => id)

  const range = (start: number, end: number) => Array.from({ length: end - start }, (_, index) => start + index)

  beforeEach(() => {
    server = new FakeServer(35)
    viewer = { viewChange: new Subject<ListRange>() }
  })

  describe('pagination', () => {
    it('should not load anything until it is connected', () => {
      const dataSource = create()

      expect(server.requests).toEqual([])
      expect(dataSource.total()).toBeUndefined()
    })

    it('should load the first page when connected', () => {
      const dataSource = create()
      let items: readonly User[] = []

      dataSource.connect(viewer).subscribe((value) => (items = value))

      expect(server.pages).toEqual([0])
      expect(ids(dataSource)).toEqual(range(0, 10))
      expect(items).toBe(dataSource.items())
      expect(dataSource.total()).toBe(35)
    })

    it('should load the next page only when the end is reached', () => {
      const dataSource = create()
      dataSource.connect(viewer)

      viewer.viewChange.next({ start: 0, end: 9 })
      expect(server.pages).toEqual([0])

      viewer.viewChange.next({ start: 1, end: 10 })
      expect(server.pages).toEqual([0, 1])
      expect(ids(dataSource)).toEqual(range(0, 20))
    })

    it('should load as many pages as needed to fill the view, in order', () => {
      const dataSource = create()
      dataSource.connect(viewer)

      viewer.viewChange.next({ start: 0, end: 25 })

      expect(server.pages).toEqual([0, 1, 2])
      expect(ids(dataSource)).toEqual(range(0, 30))
    })

    it('should stop after the last page', () => {
      const dataSource = create()
      dataSource.connect(viewer)

      viewer.viewChange.next({ start: 0, end: 100 })
      viewer.viewChange.next({ start: 0, end: 101 })
      dataSource.loadMore()

      expect(server.pages).toEqual([0, 1, 2, 3])
      expect(ids(dataSource)).toEqual(range(0, 35))
    })

    it('should stop if the server returns an empty page', () => {
      const load = vi.fn(() => of({ content: [], last: false, totalElements: 0 }))
      create({ load }).connect(viewer)

      viewer.viewChange.next({ start: 0, end: 10 })

      expect(load).toHaveBeenCalledTimes(1)
    })

    it('should not load every page when it is used in a table', () => {
      const dataSource = create()

      dataSource.connect({ viewChange: new BehaviorSubject({ start: 0, end: Number.MAX_VALUE }) })
      expect(server.pages).toEqual([0])

      dataSource.loadMore()
      expect(server.pages).toEqual([0, 1])
    })

    it('should not request a page while another is loading', () => {
      const responses: Subject<Page<User>>[] = []
      const load = vi.fn(() => {
        const response = new Subject<Page<User>>()
        responses.push(response)
        return response
      })
      const dataSource = create({ load })
      dataSource.connect(viewer)

      expect(dataSource.loading()).toBe(true)
      viewer.viewChange.next({ start: 0, end: 10 })
      dataSource.loadMore()
      expect(load).toHaveBeenCalledTimes(1)

      responses[0].next(server.getPage({ page: 0, size: PAGE_SIZE }))
      expect(load).toHaveBeenCalledTimes(2)
      expect(dataSource.loading()).toBe(true)
    })

    it.each([0, -1, 1.5])('should reject %s as page size', (pageSize) => {
      expect(() => create({ pageSize })).toThrow()
    })
  })

  describe('sort and filter', () => {
    it('should send the initial sort and filter', () => {
      create({ sort: { field: 'id', direction: 'desc' }, filter: 'User 1' }).connect(viewer)

      expect(server.requests).toEqual([
        { page: 0, size: PAGE_SIZE, sort: { field: 'id', direction: 'desc' }, filter: 'User 1' },
      ])
    })

    it('should start again from the first page', () => {
      const dataSource = create()
      dataSource.connect(viewer)
      dataSource.loadMore()

      dataSource.sortBy({ field: 'id', direction: 'desc' })
      expect(ids(dataSource)).toEqual(range(25, 35).reverse())

      dataSource.filterBy('User 2')
      expect(ids(dataSource)).toEqual([...range(20, 30).reverse(), 2].slice(0, 10))
      expect(dataSource.total()).toBe(11)
      expect(server.pages).toEqual([0, 1, 0, 0])
    })

    it('should ignore the response of the previous filter', () => {
      const responses = new Map<string | undefined, Subject<Page<User>>>()
      const load = ({ filter }: PageRequest<string>) => {
        const response = new Subject<Page<User>>()
        responses.set(filter, response)
        return response
      }
      const dataSource = create({ load })
      dataSource.connect(viewer)
      dataSource.filterBy('new')

      responses.get('new')?.next({ content: [{ id: 1, name: 'new' }], last: true, totalElements: 1 })
      responses.get(undefined)?.next({ content: [{ id: 2, name: 'old' }], last: true, totalElements: 1 })

      expect(ids(dataSource)).toEqual([1])
    })

    it('should filter from an effect without running it again', () => {
      const filter = signal('User 1')
      const dataSource = create({
        load: (request) => {
          dataSource.items()
          return server.load(request)
        },
      })
      TestBed.runInInjectionContext(() => effect(() => dataSource.filterBy(filter())))

      TestBed.tick()
      TestBed.tick()
      expect(server.requests.length).toBe(1)

      filter.set('User 2')
      TestBed.tick()
      expect(server.requests.length).toBe(2)
    })
  })

  describe('errors', () => {
    it('should expose the error and load again with retry', () => {
      let fail = true
      const error = new Error('500')
      const load = vi.fn((request: PageRequest<string>) => (fail ? throwError(() => error) : server.load(request)))
      const dataSource = create({ load })
      dataSource.connect(viewer)

      expect(dataSource.error()).toBe(error)
      expect(dataSource.loading()).toBe(false)

      viewer.viewChange.next({ start: 0, end: 10 })
      expect(load).toHaveBeenCalledTimes(1)

      fail = false
      dataSource.retry()
      expect(dataSource.error()).toBeUndefined()
      expect(ids(dataSource).slice(0, 10)).toEqual(range(0, 10))
    })

    it('should catch the errors thrown by the loader', () => {
      const dataSource = create({
        load: () => {
          throw new Error('invalid filter')
        },
      })

      dataSource.connect(viewer)

      expect(dataSource.error()).toEqual(new Error('invalid filter'))
      expect(dataSource.loading()).toBe(false)
    })

    it('should not mix items of two filters if the first page fails', () => {
      let fail = false
      const dataSource = create({
        load: (request) => (fail ? throwError(() => new Error('500')) : server.load(request)),
      })
      dataSource.connect(viewer)
      fail = true
      dataSource.filterBy('User 3')
      fail = false

      dataSource.loadMore()

      expect(ids(dataSource)).toEqual([3, 30, 31, 32, 33, 34])
    })

    it('should stop loading if the request has no response', () => {
      const dataSource = create({ load: () => EMPTY })

      dataSource.connect(viewer)

      expect(dataSource.loading()).toBe(false)
    })
  })

  describe('update and remove', () => {
    it('should update an item without requests', () => {
      const dataSource = create()
      dataSource.connect(viewer)
      const previousItems = dataSource.items()

      dataSource.update({ id: 3, name: 'New name' })
      dataSource.update({ id: 99, name: 'Not loaded' })

      expect(dataSource.items()[3].name).toBe('New name')
      expect(dataSource.items()).not.toBe(previousItems)
      expect(dataSource.items().length).toBe(10)
      expect(server.requests.length).toBe(1)
    })

    it('should not skip any item after removing one', () => {
      const dataSource = create()
      dataSource.connect(viewer)
      dataSource.loadMore()

      const [, , removed] = server.users.splice(0, 3)
      server.users.unshift({ id: 0, name: 'User 0' }, { id: 1, name: 'User 1' })
      dataSource.remove(removed)
      expect(ids(dataSource)).toEqual([0, 1, ...range(3, 21)])
      expect(dataSource.total()).toBe(34)

      dataSource.loadMore()
      expect(ids(dataSource)).toEqual([0, 1, ...range(3, 31)])
    })

    it('should not request anything after removing an item if all are loaded', () => {
      server = new FakeServer(5)
      const dataSource = create()
      dataSource.connect(viewer)

      dataSource.remove({ id: 2, name: '' })
      dataSource.remove({ id: 99, name: '' })

      expect(ids(dataSource)).toEqual([0, 1, 3, 4])
      expect(dataSource.total()).toBe(4)
      expect(server.requests.length).toBe(1)
    })
  })

  describe('disconnect', () => {
    it('should cancel the request in progress and stop listening to the view', () => {
      const response = new Subject<Page<User>>()
      const dataSource = create({ load: () => response })
      dataSource.connect(viewer)

      dataSource.disconnect()

      expect(response.observed).toBe(false)
      expect(viewer.viewChange.observed).toBe(false)
      expect(dataSource.loading()).toBe(false)
    })

    it('should keep the items when it is connected again', () => {
      const dataSource = create()
      dataSource.connect(viewer)
      dataSource.disconnect()

      dataSource.connect(viewer)
      viewer.viewChange.next({ start: 0, end: 10 })

      expect(server.pages).toEqual([0, 1])
      expect(ids(dataSource)).toEqual(range(0, 20))
    })
  })
})
