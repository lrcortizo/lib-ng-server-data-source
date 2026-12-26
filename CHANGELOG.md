# Changelog

Versions follow [Semantic Versioning](https://semver.org).

## 2.0.0

`ServerDataSource` has been rewritten. The previous version didn't export it, so it couldn't be used from the package.

### Breaking changes

- Angular 21 or 22 is required.
- `ServerDataSource` receives an object with the options. `load` is a function that receives the page to request, instead
  of an observable that depended on an object being modified.
- `ServerDataSourceService` is removed. Use `update()` and `remove()` of the data source.
- `ServerDataSourceModule` and `ServerDataSourceComponent`, which were empty, are removed.
- `PagedData` is now `Page` and only needs `content`, `last` and `totalElements`. `Pagination` is now `PageRequest`.

### Added

- `sortBy()`, `filterBy()`, `reload()` and `loadMore()`.
- `items`, `loading`, `error` and `total` signals.
- Error handling, with `retry()`.
- Tests and continuous integration.

### Fixed

- The loading indicator stayed active forever after an error.
- Deleting or updating an item affected every data source of the application, even with other types of items.
- Several pages could be requested at the same time and be shown out of order.
- Only one page was loaded when more were needed to fill the view.
- The data source couldn't be connected again after being disconnected, and some subscriptions were never closed.

## 1.0.1

- First version.
