# 09. My AGS Product Map, Corrected

In week 1 I wrote [01. AGS Product Map and Glossary](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5255987216) from the docs and training pages. In M9 I checked parts of it against running systems and code, and this page marks what I got wrong.

![Where my week 1 map was off](m9-prove/product-map.png)

*Numbers match the table below. A filled red marker means wrong in week 1, an outlined teal marker means missing in week 1.*

## What I got wrong in week 1

| # | Week 1 said | What is true | How I found out |
| --- | --- | --- | --- |
| 1 | **Wrong.** "AGS ... is built as loosely coupled microservices that each serve REST APIs." | Each service still has its own REST API, but on the internal environment many of them run together in one Go deployment: `ags-online-go` (8 modules: achievement, challenge, cloudsave, inventory, leaderboard, seasonpass, social, ugc), `ags-foundations-go` (10) and `ags-multiplayer-go` (7). Statistics is now a Go rewrite (`justice-social-go-service`) that runs inside `ags-online-go`. | `/social/version` and `/leaderboard/version` return the same build date (2026-12-07T00:09:39). In Loki, the logs for `/social` are labeled `service="ags-online-go"`. |
| 2 | **Missing.** Game Analytics was one cell: "telemetry and dashboards". | It is a pipeline: telemetry API, then a Kafka topic per namespace and event name, a connector that writes to S3, an hourly ETL into a Bronze table, an hourly dbt run into a Silver table, a daily dbt run for the dashboard tables, the metrics API, and finally the Admin Portal charts. The Game Standard Dashboards can lag up to a day. Custom events are not processed unless `INGEST_CUSTOM_TELEMETRY` is on. | I sent one `GameStandardEvent` at 08:39 WIB on 2026-12-07 and found it in the connector log (08:39), the ETL log (09:10) and the hourly dbt log (09:31). |
| 3 | **Wrong.** AIS is the analytics add-on with "data warehouse, data connectors ... New customers use Game Analytics in Foundations." | Data connectors are not AIS only. Game Analytics in Foundations has its own Data Connector (S3, Redshift, Snowflake). It is not available on Public Cloud. | [Analytics Data Connector](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/data-connector/) |
| 4 | **Missing.** Admin Portal: "The web portal where a studio configures AGS." | Table pages, like Statistics, go through a small server (`adminportal-server`) that checks permission, fetches all rows from the service, and does paging, search and caching. Other pages, like Achievements, call the service directly. Permission is checked in three places: the UI, that server, and the service. | In DevTools, the Statistics page called `POST .../table-query/social.getStats`. Calling the Statistics admin API directly as a player returned 403 with `ADMIN:NAMESPACE:{namespace}:STAT`. |
| 5 | **Missing.** Customer Portal: "AccelByte's internal portal that lists customers, their Private Cloud deployments, and their active packages." | It tracks more than deployments. Its data is organized as organization, then project, then environments and namespaces. It also keeps product entitlements and launch and live-ops dates. | The Customer Portal database schema (`0001_initialize_schema.up.sql`): `organizations`, `projects`, `environments`, `namespaces`, `product_entitlements`, `events`. |
| 6 | **Missing.** No docs portal on the map. | `docs.accelbyte.io` is built from a docs-as-code repo, in English and Japanese. | The `accelbyte-documentation` repo. |

## What still holds

The three packages and their combinations, Public Cloud versus Private Cloud, namespaces and IAM clients, and the Getting Started flow are still right. The AIS row is right about custom Grafana dashboards. The adjacent products (AMS, Extend, ADT, AIS, AGS AI Analytics) are unchanged.

I didn't verify the week 1 line that the Config Service reads the active packages from the Customer Portal, so I left it as it was.

## Sources

- [01. AGS Product Map and Glossary](https://accelbyte.atlassian.net/wiki/spaces/AI/pages/5255987216), my week 1 page
- [Game Analytics](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/), [Analytics Data Connector](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/data-connector/), [Introduction to AIS](https://docs.accelbyte.io/gaming-services/modules/ais/)
- [Game Standard Events](https://docs.accelbyte.io/gaming-services/modules/foundations/analytics/telemetry-types/game-standard-events/), [Statistics](https://docs.accelbyte.io/gaming-services/modules/online/statistics/)
- My M9 Do run on 2026-12-07 in namespace `dzakwan-rpsarena`: Loki logs for the connector, ETL and dbt jobs, and the Admin Portal Statistics page
