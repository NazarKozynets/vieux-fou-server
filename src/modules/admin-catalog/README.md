# Admin catalog

The owner can list, create and edit catalog products through `/api/admin/catalog`. The list includes hidden products. Both write endpoints take the complete product form with `active` and return the saved product. Creation assigns a server-generated ID. Slug conflicts return `409`.

The shared auth guard requires a session and checks the origin of writes. Product images refer to existing raster assets under `/images/` on the storefront. The cover path is required. The gallery paths and tag are optional and can be cleared by omitting them from a replacement form.

The catalog repository owns all writes to current product data. Migration `006_admin_catalog.sql` keeps existing products published. The public catalog reader filters hidden products in PostgreSQL, including lookups for new orders. Saved orders continue to use their purchase snapshots.
