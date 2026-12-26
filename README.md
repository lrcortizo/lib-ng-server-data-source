# lib-ng-server-data-source

[![CI](https://github.com/lrcortizo/lib-ng-server-data-source/actions/workflows/ci.yml/badge.svg)](https://github.com/lrcortizo/lib-ng-server-data-source/actions/workflows/ci.yml)

Angular CDK data source with server-side pagination, sorting and filtering. It loads the next page when the user reaches
the end of a virtual scroll, and it also works with CDK and Material tables.

- Loading, error and total as signals.
- Only one request at a time: a new sort or filter cancels the previous one.
- Items can be updated and removed without loading the whole list again.
- No dependencies other than Angular, the CDK and RxJS.

Requires Angular 21 or 22. See the [changelog](CHANGELOG.md) to upgrade from a previous version.

## Installation

The library is not published in npm. Build the package:

```bash
git clone https://github.com/lrcortizo/lib-ng-server-data-source.git
cd lib-ng-server-data-source
npm install
npm run pack
```

And install it in your project:

```bash
npm install @angular/cdk ../lib-ng-server-data-source/server-data-source-2.0.0.tgz
```

## Usage

```ts
import { ScrollingModule } from '@angular/cdk/scrolling'
import { HttpClient } from '@angular/common/http'
import { Component, inject } from '@angular/core'
import { Page, ServerDataSource } from 'server-data-source'

@Component({
  selector: 'app-users',
  imports: [ScrollingModule],
  template: `
    <input #name (change)="dataSource.filterBy(name.value)" aria-label="Name" />
    <button (click)="dataSource.sortBy({ field: 'name', direction: 'desc' })">Sort</button>

    <cdk-virtual-scroll-viewport itemSize="48" style="height: 400px">
      <div *cdkVirtualFor="let user of dataSource" style="height: 48px">{{ user.name }}</div>
    </cdk-virtual-scroll-viewport>

    @if (dataSource.loading()) {
      <p>Loading...</p>
    } @else if (dataSource.error()) {
      <button (click)="dataSource.retry()">Retry</button>
    } @else {
      <p>{{ dataSource.items().length }} of {{ dataSource.total() }}</p>
    }
  `,
})
export class Users {
  private readonly http = inject(HttpClient)

  readonly dataSource = new ServerDataSource<User, string>({
    load: ({ page, size, sort, filter }) =>
      this.http.get<Page<User>>('/api/users', {
        params: {
          page,
          size,
          ...(sort && { sort: `${sort.field},${sort.direction}` }),
          ...(filter && { name: filter }),
        },
      }),
    trackBy: (user) => user.id,
  })
}
```

`load` must return an object with `content`, `last` and `totalElements`, like the `Page` of Spring Data. If your server
uses another format, convert it with `map`.

In a table, use it as `[dataSource]`. The first page is loaded automatically, and the next ones with `loadMore()`.

## API

### Options

| Option     | Description                                                                 | Default  |
| ---------- | --------------------------------------------------------------------------- | -------- |
| `load`     | Function that requests a page. Receives `page`, `size`, `sort` and `filter` | Required |
| `trackBy`  | Function that returns the unique identifier of an item                      | Required |
| `pageSize` | Items per page                                                              | `20`     |
| `sort`     | Initial sort                                                                | None     |
| `filter`   | Initial filter, of any type                                                 | None     |

### Signals

| Signal    | Description                                                    |
| --------- | -------------------------------------------------------------- |
| `items`   | Loaded items                                                   |
| `loading` | Whether there is a request in progress                         |
| `error`   | Error of the last request                                      |
| `total`   | Items in the server, or `undefined` until the first page loads |

### Methods

| Method            | Description                                                          |
| ----------------- | -------------------------------------------------------------------- |
| `sortBy(sort)`    | Changes the sort and starts again from the first page                |
| `filterBy(value)` | Changes the filter and starts again from the first page              |
| `reload()`        | Starts again from the first page, for example after creating an item |
| `loadMore()`      | Loads the next page                                                  |
| `retry()`         | Repeats the request that failed                                      |
| `update(item)`    | Replaces an item that has changed                                    |
| `remove(item)`    | Removes an item that has already been deleted in the server          |

## Development

```bash
npm test        # tests
npm run lint    # ESLint and Prettier
npm run build   # package in dist/server-data-source
```

## License

[MIT](LICENSE)
