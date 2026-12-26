import { CollectionViewer, DataSource, ListRange } from '@angular/cdk/collections'
import { Signal, signal, untracked } from '@angular/core'
import { BehaviorSubject, defer, Observable, Subscription, take } from 'rxjs'
import { Page, PageRequest, Sort } from './page'

export interface ServerDataSourceOptions<T, F = unknown> {
  /** Requests a page to the server. */
  load: (request: PageRequest<F>) => Observable<Page<T>>
  /** Unique identifier of an item, used to update and remove it. */
  trackBy: (item: T) => unknown
  /** Items per page. Default: 20. */
  pageSize?: number
  sort?: Sort
  filter?: F
}

const DEFAULT_PAGE_SIZE = 20

/**
 * Data source that loads its items from the server page by page.
 *
 * With virtual scroll, the next page is loaded when the end of the list is reached. With a table, use `loadMore()`.
 */
export class ServerDataSource<T, F = unknown> extends DataSource<T> {
  readonly items: Signal<readonly T[]>

  readonly loading: Signal<boolean>

  /** Error of the last request. Automatic loading stops until `retry()`, `reload()` or a new sort or filter. */
  readonly error: Signal<unknown>

  /** Number of items in the server, or `undefined` until the first page is loaded. */
  readonly total: Signal<number | undefined>

  private readonly pageSize: number

  private readonly itemsSignal = signal<readonly T[]>([])

  private readonly loadingSignal = signal(false)

  private readonly errorSignal = signal<unknown>(undefined)

  private readonly totalSignal = signal<number | undefined>(undefined)

  private readonly itemsStream = new BehaviorSubject<readonly T[]>([])

  private sort?: Sort

  private filter?: F

  /** The next page must be the first one and replace all the items. */
  private restart = true

  private allLoaded = false

  private visibleEnd = 0

  private viewSubscription?: Subscription

  private request?: Subscription

  constructor(private readonly options: ServerDataSourceOptions<T, F>) {
    super()
    this.pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE
    if (!Number.isInteger(this.pageSize) || this.pageSize <= 0) {
      throw new Error('pageSize must be an integer greater than 0')
    }
    this.sort = options.sort
    this.filter = options.filter
    this.items = this.itemsSignal.asReadonly()
    this.loading = this.loadingSignal.asReadonly()
    this.error = this.errorSignal.asReadonly()
    this.total = this.totalSignal.asReadonly()
  }

  override connect(collectionViewer: CollectionViewer): Observable<readonly T[]> {
    this.viewSubscription?.unsubscribe()
    this.visibleEnd = 0
    this.viewSubscription = collectionViewer.viewChange.subscribe((range) => this.onViewChange(range))
    if (this.restart && !this.request) {
      this.loadPage()
    }
    return this.itemsStream.asObservable()
  }

  /** Cancels the request in progress. The items are kept, so the data source can be connected again. */
  override disconnect(): void {
    this.viewSubscription?.unsubscribe()
    this.viewSubscription = undefined
    this.cancelRequest()
  }

  /** Loads the next page, unless there is a request in progress or all the items are already loaded. */
  loadMore(): void {
    if (!this.request && !this.allLoaded) {
      this.loadPage()
    }
  }

  /** Repeats the request that failed. */
  retry(): void {
    if (this.hasError()) {
      this.loadPage()
    }
  }

  /** Loads the first page again. The current items are kept until it is received. */
  reload(): void {
    this.restart = true
    this.allLoaded = false
    this.visibleEnd = 0
    this.loadPage()
  }

  sortBy(sort: Sort | undefined): void {
    this.sort = sort
    this.reload()
  }

  filterBy(filter: F | undefined): void {
    this.filter = filter
    this.reload()
  }

  /** Replaces an item that has changed, without requests to the server. */
  update(item: T): void {
    const id = this.options.trackBy(item)
    if (this.findIndex(id) >= 0) {
      this.setItems(this.itemsStream.value.map((current) => (this.options.trackBy(current) === id ? item : current)))
    }
  }

  /**
   * Removes an item that has already been deleted in the server.
   *
   * The next items move one position in the server, so the last page is requested again to not skip any of them.
   */
  remove(item: T): void {
    const index = this.findIndex(this.options.trackBy(item))
    if (index < 0) {
      return
    }
    this.setItems(this.itemsStream.value.filter((_, current) => current !== index))
    this.totalSignal.update((total) => (total === undefined ? total : total - 1))
    if (this.restart || !this.allLoaded) {
      this.loadPage()
    }
  }

  private onViewChange(range: ListRange): void {
    // Tables always ask for all the rows
    if (range.end === Number.MAX_VALUE) {
      return
    }
    this.visibleEnd = range.end
    this.loadVisible()
  }

  private loadVisible(): void {
    const endReached = this.visibleEnd > 0 && this.visibleEnd >= this.itemsStream.value.length
    if (endReached && !this.hasError()) {
      this.loadMore()
    }
  }

  private loadPage(): void {
    this.cancelRequest()
    const page = this.restart ? 0 : Math.floor(this.itemsStream.value.length / this.pageSize)
    this.errorSignal.set(undefined)
    this.loadingSignal.set(true)

    const request = new Subscription()
    this.request = request
    // Untracked, so an effect that sorts or filters doesn't depend on the signals read by the loader
    request.add(
      defer(() =>
        untracked(() => this.options.load({ page, size: this.pageSize, sort: this.sort, filter: this.filter })),
      )
        .pipe(take(1))
        .subscribe({
          next: (response) => {
            this.finishRequest()
            this.addPage(page, response)
          },
          error: (error: unknown) => {
            this.finishRequest()
            this.errorSignal.set(error ?? new Error('Error loading the page'))
          },
          complete: () => {
            // The request was completed without a response
            if (this.request === request) {
              this.finishRequest()
            }
          },
        }),
    )
  }

  private addPage(page: number, response: Page<T>): void {
    this.restart = false
    this.allLoaded = response.last || response.content.length === 0
    this.totalSignal.set(response.totalElements)
    this.setItems([...this.itemsStream.value.slice(0, page * this.pageSize), ...response.content])
    this.loadVisible()
  }

  private setItems(items: readonly T[]): void {
    this.itemsSignal.set(items)
    this.itemsStream.next(items)
  }

  private finishRequest(): void {
    this.request = undefined
    this.loadingSignal.set(false)
  }

  private cancelRequest(): void {
    this.request?.unsubscribe()
    this.finishRequest()
  }

  private hasError(): boolean {
    return untracked(this.errorSignal) !== undefined
  }

  private findIndex(id: unknown): number {
    return this.itemsStream.value.findIndex((item) => this.options.trackBy(item) === id)
  }
}
