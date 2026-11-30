# DrainWatch AI

**Detect Early. Respond Faster. Build Safer Communities.**

DrainWatch AI is an AI-powered, cloud-ready intelligent urban drainage monitoring, blockage assessment, and early-warning civic technology platform.

## Core Capabilities

- **Multi-Step Citizen Reporting & PWA Offline Queue**: Supports compressed JPEG/PNG/WebP uploads, interactive Leaflet + OpenStreetMap pin selection, Browser Geolocation, reverse geocoding, and IndexedDB offline draft recovery.
- **Gemini Computer Vision Triage**: Server-side `@google/genai` (`gemini-4-hydrogen`) structured JSON analysis identifies visible surface waste, curb waterlogging, and damaged grates while explicitly framing results as preliminary assessments requiring human field inspection.
- **Smart Duplicate Detection**: Evaluates Haversine spatial distance, timestamp proximity, category match, and Jaccard text similarity to link related complaints without deleting original resident submissions.
- **Configurable Priority Scoring Engine**: Weighted 0–100 score combining visual severity, nearby duplicate density, unresolved duration, and Open-Meteo rainfall forecasts.
- **DBSCAN Spatial Hotspot Clustering**: Identifies recurring drainage problem corridors directly on the GIS Monitoring Map.
- **Role-Based Access Control & Security**: Enforces scrypt password hashing, HMAC-signed JWT sessions (`Authorization: Bearer` + `HttpOnly; Secure; SameSite=None; Partitioned` cookies), Helmet CSP, API rate limiting, magic-byte file verification, expiring signed media URLs, and audit logging.
- **Before-and-After Resolution Verification**: Maintenance crews must upload a completion photograph before marking any task resolved, paired with optional AI visual change comparison for administrator review.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure environment variables (copy `.env.example` to `.env` or configure via Secrets):
   - `GEMINI_API_KEY` — Required for live Gemini Vision analysis and the AI Report Assistant.
   - `ADMIN_PASSCODE` — Optional passcode to protect live administrator initialization (if unset, the first live admin can be claimed once via the UI).
3. Run development server (Express + Vite + WebSockets on port 3000):
   ```bash
   npm run dev
   ```
4. Build and start production bundle:
   ```bash
   npm run build
   npm start
   ```

## Demonstration vs. Live Mode

- **Demo Sandbox (`DEMO DATA`)**: Isolated evaluation profiles (`Citizen`, `Maintenance Staff`, `Administrator`) and sample Bengaluru drainage incidents let evaluators test every workflow without polluting live citizen records.
- **Live Cloud Mode**: Public registration creates `Citizen` accounts; administrators can manage staff roles, configure priority weights, and export CSV reports.
- **Supabase PostgreSQL Migration**: See `supabase/migrations/001_initial_schema.sql` for the complete PostgreSQL + PostGIS + Row Level Security schema.
