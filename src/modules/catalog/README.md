# Catalog

Catalog owns product identifiers, slugs, model membership, shared measurements, prices and each color's size range. Inventory computes availability by product ID and size. Orders own purchase snapshots and shipping.

`presentation/http` delegates to `GetCatalogUseCase` through `StorefrontCatalogReader`. `CatalogReader` supplies stored product facts to internal consumers. `CatalogModule` registers `DatabaseCatalogRepository` and seeds initial products without overwriting existing records. The static adapter is a test fixture.

`GET /api/products` returns a flat list of published colors. `GET /api/products/:slug` returns the published color at its existing slug or a 404. `modelId`, `modelName` and `measurements` describe the shared model. `availability` contains one entry per size in `sizes`, in the same order. A missing row in `stock_availability`, an unset count or an exhausted quantity yields `available: false`.

Migration `007_catalog_models.sql` puts `vf-tee-01` and `vf-tee-02` in one model and gives every other existing color its own model. The same assignments apply when a fresh database seeds the products. Catalog IDs, slugs, payloads and publication remain intact.
