# Source contracts and policy

Verified references:

- [MISO real-time APIs](https://www.misoenergy.org/markets-and-operations/RTDataAPIs/) links public source data; use the production `https://public-api.misoenergy.org/api/RealTimeTotalLoad` and `/api/FuelMix/Today` routes. Do not use the CI host for normal ingestion.
- [EIA API documentation](https://www.eia.gov/opendata/documentation.php): user key required, numeric values returned as strings. Hourly `electricity/rto/region-data` and `fuel-type-data`, respondent MISO. Four-day bounded query is below the 5,000-record limit for these metrics.
- [NWS API documentation](https://www.weather.gov/documentation/services-web-api): identify the application with User-Agent. `/points/39.8441,-89.6779` discovers forecast grid; `/stations/KSPI/observations/latest` supplies observed weather; `/alerts/active?area=IL` supplies active Illinois alerts.

Fetches retry 429 and server/network failures twice, respect numeric Retry-After with a 30-second cap, and use 20-second timeouts. No secret-bearing URLs or raw exceptions are logged. Health exposes failure even when prior observations are retained. A schema error rejects the source batch transactionally; no malformed numeric data are silently inserted. Current rejection count denotes failed batches when normalization cannot count individual malformed rows.

Freshness thresholds: EIA delayed after 120 minutes, stale after 240; MISO/NWS delayed after 20 minutes, stale after 120. Forecast issue timestamps and observation timestamps remain separate from valid-time metadata. Future timestamps beyond five minutes are errors. Source health takes the worst state across latest metric samples. Per-observation age is displayed. These latency budgets are initial operational policies, not upstream guarantees.

MISO fuel categories preserve storage, oil and unknown category names; imports are a flow, not generation. “Other” is not decomposed into fabricated hydro values. Missing/null weather observations remain absent. Alert freshness is query time, explicitly recorded in metadata; original alert sent/expiry fields are retained.

Current weather coverage is a single Springfield station and Illinois alerts. This is deliberately a partial view of MISO. No PowerOutage.us endpoint is queried. Review upstream terms before any redistribution or expanded commercial ingestion.

## Historical map geometry

The bundled MISO GeoJSON comes from [PNNL's published ISO layer](https://www.arcgis.com/home/item.html?id=a46da7ed5ccd467e817c581ea02b73c1), attributed to ORNL/LANL/INL/NGA HSIP. Source: FERC 714, EIA 860/861, Census TIGER; source date 2020-06-24, validation 2021-05-28. Retrieved 2026-09-07 using the public FeatureServer query, MISO only, WGS84, maximum simplification offset 0.02 degrees. It is labeled HISTORICAL GEOMETRY on screen. It is not verified current and is unsuitable for current membership or asset-impact assertions.
