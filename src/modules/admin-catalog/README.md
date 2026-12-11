# Admin catalog

The owner can list, create and edit colors through `/api/admin/catalog`. The list returns `{ items, models }` and includes hidden colors. Both color writes take the complete product form with `active` and return the saved color with its model. Creation assigns a new color ID. An optional `modelId` links to an existing model. Omitting it on create creates an individual model, while omitting it on update keeps the current model. Unknown model IDs return `404` and duplicate slugs return `409`.

`GET /api/admin/catalog/models` returns `{ items }`. `PATCH /api/admin/catalog/models/:id` updates the model name and replaces its measurement table. The request contains `name` and `measurements`, with at most one positive width and length in centimeters per size. An empty table clears the measurements. Every color linked to the model reads the same table.

The shared auth guard requires a session and checks the origin of writes. Product images refer to existing raster assets under `/images/` on the storefront. The cover path is required. The gallery paths and tag are optional and can be cleared by omitting them from a replacement form.

Storefront and order lookups filter hidden colors in PostgreSQL. Saved orders continue to use their purchase snapshots. Catalog writes record `catalog.changed` in the transaction that persists the change.
