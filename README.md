# RoutePlanner

Mobiele PWA die automatisch 3 routes (lus of A→B) voorstelt, met GPX-export naar Garmin.

## Starten
1. `npm install`
2. Maak `.dev.vars` met `GRAPHHOPPER_KEY=...`
3. Terminal 1: `npm run worker:dev` (na `npm run build`), terminal 2: `npm run dev`
4. Deploy: `wrangler secret put GRAPHHOPPER_KEY` en `npm run deploy`

Tests: `npm test`. Plan en keuzes: zie de planbeschrijving in de sessie.
