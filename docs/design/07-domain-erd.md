# 7. Domain model

> Part of the [design document](README.md). The authority is the schema the plugin ships; this is its map.

## Storage tiers

| Tier | Holds |
|---|---|
| Committed, `shapeup/<slug>/` | shaping, `plan.md`, project profile, `REPORT.md`; `shapeup/knowledge-base/` |
| Local, `.shapeup/<slug>/` | receipt, launch record, orders, results, slice-check verdicts and trials, receipts, gate ledger, decision log, evaluation, QA, census |

## 7.1 — The envelope port

```mermaid
erDiagram
    PLAN ||--|{ REQUIREMENT : holds
    REQUIREMENT ||--|{ CASE : answers
    PLAN ||--|{ SLICE : holds
    SLICE ||--|{ REQUIREMENT : owns
    SLICE ||--o{ WORK_ORDER : "is built by"
    WORK_ORDER ||--o| WORK_RESULT : "answered by"
    SLICE ||--o{ TRIAL : "witnessed by"
    VERDICT ||--|{ CRITERION : grades
    CRITERION }o--|| CASE : names
```

## 7.2 — The evidence chain

A criterion names a case; a case belongs to a requirement; a requirement to one slice; the slice's files are what an
order may write; its trials hash the artifact the verdict cites.
