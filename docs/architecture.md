# DrainWatch AI — Architecture & Diagrams

## 1. System Architecture Diagram

```mermaid
flowchart LR
  C[Citizen / Staff / Admin Browser & PWA] -->|HTTPS / WSS| S[Express Server :3000]
  S -->|SPA Assets| V[React + Vite + Tailwind + Leaflet]
  S -->|REST + RBAC + Rate Limiter| API[API Routers /api/*]
  API -->|SQLite WAL / Supabase SQL| DB[(Relational Database)]
  API -->|Signed Expiring URLs| ST[(Confined Image Storage)]
  API -->|Server-Side SDK| GEM[Gemini 4 Hydrogen Vision & Assistant]
  API -->|15m Cached Forecast| MET[Open-Meteo Weather API]
  S -->|Real-Time Events| WS[WebSocket Hub /ws]
```

## 2. Database Entity-Relationship Diagram

```mermaid
erDiagram
  PROFILES ||--o{ DRAINAGE_REPORTS : submits
  PROFILES ||--o{ REPORT_ASSIGNMENTS : assigned_to
  PROFILES ||--o{ NOTIFICATIONS : receives
  DRAINAGE_REPORTS ||--o{ AI_ANALYSES : analyzed_by
  DRAINAGE_REPORTS ||--o{ REPORT_ASSIGNMENTS : dispatched_via
  DRAINAGE_REPORTS ||--o{ STATUS_HISTORY : logs
  DRAINAGE_REPORTS ||--o{ REPORT_EVIDENCE : attaches
  DRAINAGE_REPORTS ||--o{ RELATED_REPORTS : links
```

## 3. Report & AI Triage Sequence Diagram

```mermaid
sequenceDiagram
  actor Citizen
  participant UI as React PWA
  participant API as Express Backend
  participant DB as SQLite / PostgreSQL
  participant AI as Gemini Vision
  participant Wx as Open-Meteo

  Citizen->>UI: Upload drain photo + GPS pin
  UI->>API: POST /api/storage/upload (magic-byte check)
  API-->>UI: HMAC signed image URL
  UI->>API: POST /api/reports
  API->>DB: Insert report + check Haversine duplicates
  API->>Wx: Fetch rainfall context (15m cache)
  API->>AI: Structured JSON surface assessment
  AI-->>API: Category, severity, confidence, indicators
  API->>DB: Save ai_analyses + weighted priority score
  API-->>UI: Report ID + Priority + Broadcast WebSocket
```
