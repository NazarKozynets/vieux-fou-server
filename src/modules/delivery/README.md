# Delivery directory

Owns Ukrainian carrier directory browsing and authoritative delivery selection resolution. The public `ResolveDeliveryUseCase.execute(DeliverySelection)` returns a `DeliverySnapshot`; orders own persistence and replay of that snapshot. Directory access has no database writes and does not create parcels, collect money, or issue waybills.

`DeliveryModule` exports `ResolveDeliveryUseCase`. It reads optional server-only `NOVA_POSHTA_API_KEY` and `UKRPOSHTA_BEARER_TOKEN` at startup. Missing credentials disable that carrier without making network calls. `/delivery/options` reports credential availability, not a live health check. Never send keys to the client or store them in browser configuration.

HTTP endpoints (under the application's `/api` prefix):

- `GET /delivery/options`: `{ country: 'UA', carriers: [{ id, available }] }`.
- `GET /delivery/cities?carrier=...&q=...&page=1`: `{ items: [{ id, name, region }], hasMore }`, up to 20 items. Search requires 2–100 characters.
- `GET /delivery/branches?carrier=...&cityId=...&q=...&page=1`: `{ items: [{ id, name, address, postcode?, kind }], hasMore }`, up to 30 items. Branch query is optional, up to 100 characters. Page is an integer 1–100.

IDs are opaque to clients: Nova Poshta uses provider UUIDs. Ukrposhta city IDs encode `regionId:cityId`, because the documented branch lookup requires a region; branch IDs encode `postcode:officeId`. The resolver strictly validates these formats, requests current provider records, verifies branch/city membership and active status, and returns provider names/address. Clients cannot supply authoritative display text. Directory browsing cache contents never authorize checkout. Existing order retries must use the saved snapshot without calling the directory again.

Nova Poshta uses `Address/getCities` with `FindByString`, `Page`, `Limit`, and `Address/getWarehouses` with `CityRef`, `FindByString`, `Page`, `Limit`. Resolution uses targeted `Ref` lookups and accepts `WarehouseStatus=Working` only. `CategoryOfWarehouse=Postomat` maps to a locker. Results retain provider pagination even when inactive offices are excluded; a filtered page can be empty with `hasMore=true`.

Ukrposhta classifier v3.20 uses `get_city_by_region_id_and_district_id_and_city_ua?city_ua=...` and `get_postoffices_by_city_id?region_id=...&city_id=...`. Its documentation provides no pagination parameters, so bounded query-scoped results are cached and sliced locally. No whole-country download is performed. Resolution uses the documented `get_postoffices_by_city_id?postindex=...` lookup and verifies office ID, postcode, region, city, `LOCK_CODE=0`, and unrestricted access (`IS_SECURITY=0`). Blocked and restricted offices are excluded. Mobile office schedules and capacity restrictions are outside this directory.

Provider requests share an eight-request concurrency ceiling, five-second abort timeout, two-megabyte response ceiling and 2,000-record response ceiling. Browse pages cache for 60 seconds with 128 keys and 16 in-flight keys per directory category. Ukrposhta query caches cap at 32 keys/eight in-flight queries. Identical requests coalesce; failures cool down for two seconds. Successful checkout resolutions are not cached. Provider/network/credential/malformed-response failures produce generic `BusinessError('unavailable', ...)` (HTTP 503); an inactive or mismatched selection produces validation error (HTTP 400). The process-local limits complement ingress limits; they are not distributed quotas.

Official references checked on 2026-11-02:

- [Nova Poshta integration and API key setup](https://novaposhta.ua/for-business/cooperation/integration/).
- [Nova Poshta developer documentation](https://developers.novaposhta.ua/documentation) (returned HTTP 403 from the documentation fetcher).
- [Nova Poshta official widget source](https://github.com/NovaPoshta/Widgets).
- [Ukrposhta developer portal](https://dev.ukrposhta.ua/).
- [Ukrposhta Address Classifier v3.20](https://dev.ukrposhta.ua/uploads/address-classifier-v3.20-09122024-eng.pdf), sections 1, 1.3, 2.4/2.4.1 and Annex A. Bearer authorization is issued after signing a contract; requests require `www.ukrposhta.ua` and `Accept: application/json`.

Tests use synthetic fixtures and injected transports. No configured-account live requests have been performed. Owner acceptance must verify a real city and active branch for both carriers with issued credentials before production activation. Cash on delivery is an order payment preference; actual parcel creation and carrier remittance configuration remain separate integrations.
