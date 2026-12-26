import { CdkTableModule } from '@angular/cdk/table'
import { CdkVirtualScrollViewport, ScrollingModule } from '@angular/cdk/scrolling'
import { Component, viewChild } from '@angular/core'
import { TestBed } from '@angular/core/testing'
import { delay, of } from 'rxjs'
import { PageRequest } from './page'
import { ServerDataSource } from './server-data-source'

const TOTAL = 45

const createDataSource = (requests: number[]) =>
  new ServerDataSource<number>({
    load: ({ page, size }: PageRequest) => {
      requests.push(page)
      const end = Math.min((page + 1) * size, TOTAL)
      const content = Array.from({ length: end - page * size }, (_, index) => page * size + index)
      return of({ content, last: end === TOTAL, totalElements: TOTAL }).pipe(delay(1))
    },
    trackBy: (item) => item,
    pageSize: 20,
  })

@Component({
  imports: [ScrollingModule],
  template: `
    <p>{{ dataSource.loading() ? 'Loading' : dataSource.items().length + ' of ' + dataSource.total() }}</p>
    <cdk-virtual-scroll-viewport itemSize="10" minBufferPx="0" maxBufferPx="0" style="height: 100px">
      <span *cdkVirtualFor="let item of dataSource">{{ item }}</span>
    </cdk-virtual-scroll-viewport>
  `,
})
class VirtualScrollTest {
  readonly requests: number[] = []

  readonly dataSource = createDataSource(this.requests)

  readonly viewport = viewChild.required(CdkVirtualScrollViewport)
}

@Component({
  imports: [CdkTableModule],
  template: `
    <table cdk-table [dataSource]="dataSource">
      <ng-container cdkColumnDef="value">
        <th *cdkHeaderCellDef cdk-header-cell>Value</th>
        <td *cdkCellDef="let item" cdk-cell>{{ item }}</td>
      </ng-container>
      <tr *cdkHeaderRowDef="['value']" cdk-header-row></tr>
      <tr *cdkRowDef="let row; columns: ['value']" cdk-row></tr>
    </table>
  `,
})
class TableTest {
  readonly requests: number[] = []

  readonly dataSource = createDataSource(this.requests)
}

describe('ServerDataSource in Angular CDK', () => {
  it('should load the next pages with virtual scroll', async () => {
    const fixture = TestBed.createComponent(VirtualScrollTest)
    const { requests, viewport, dataSource } = fixture.componentInstance
    // There is no layout in the tests, so the size of the viewport is simulated
    fixture.detectChanges()
    vi.spyOn(viewport(), 'getViewportSize').mockReturnValue(100)
    const text = () => fixture.nativeElement.querySelector('p').textContent

    await vi.waitFor(() => expect(dataSource.items().length).toBe(20))
    await fixture.whenStable()
    expect(text()).toBe('20 of 45')
    expect(requests).toEqual([0])

    viewport().setRenderedRange({ start: 10, end: 20 })
    await vi.waitFor(() => expect(dataSource.items().length).toBe(40))
    await fixture.whenStable()
    expect(text()).toBe('40 of 45')
    expect(requests).toEqual([0, 1])

    fixture.destroy()
    expect(dataSource.loading()).toBe(false)
  })

  it('should show the first page in a table and the next one with loadMore', async () => {
    const fixture = TestBed.createComponent(TableTest)
    const { requests, dataSource } = fixture.componentInstance
    const rows = () => fixture.nativeElement.querySelectorAll('td').length

    await fixture.whenStable()
    await vi.waitFor(() => expect(rows()).toBe(20))
    expect(requests).toEqual([0])

    dataSource.loadMore()
    await vi.waitFor(() => expect(rows()).toBe(40))
    expect(requests).toEqual([0, 1])
  })
})
