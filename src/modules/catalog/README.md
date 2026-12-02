# Catalog

**Owns:** current products, identifiers, slugs, prices and available sizes. It does not own saved order snapshots or shipping.

`presentation/http` delegates to `GetCatalogUseCase`. The application consumes the async `CatalogReader` port. `CatalogModule` registers `DatabaseCatalogRepository`, seeds initial products without overwriting existing records, and exports only the reader token for composition. The static adapter is a test fixture.

`GET /api/products` returns `ProductResponseDto[]`; `GET /api/products/:slug` returns one DTO or a mapped 404. Arrays are currently complete and unpaginated because the shipped catalog is small. Adding pagination is an explicit API/client change, not a transparent optimization.

Add a catalog adapter by implementing the existing port and changing module registration. Keep current product facts authoritative for new orders; do not recalculate saved receipts. Verify API schemas, missing products, size availability and independent consumer behavior.
