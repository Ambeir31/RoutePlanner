# RoutePlanner

Mobiele PWA die automatisch 3 routes (lus of A→B) voorstelt, met GPX-export naar Garmin.

Alles draait op gratis OpenStreetMap-diensten, zonder sleutel of account:
- **Routes:** publieke Valhalla-server (`valhalla1.openstreetmap.de`)
- **Plaatsen zoeken:** Photon, met Nominatim als reserve (alleen bij Enter)

Het zijn publieke servers met een eerlijk-gebruik-regel. Voor persoonlijk gebruik is dat ruim genoeg. Wil je echt geen enkele limiet, dan kan je Valhalla zelf hosten en `V` bovenaan `worker/src/valhalla.ts` aanpassen.

## Starten
1. `npm install`
2. `npm run build`, daarna `npm run worker:dev` (en eventueel `npm run dev`)
3. Deploy: `npm run deploy` (of koppel de repo in Cloudflare Workers & Pages)

Open `/api/health` op je app-adres om te controleren of de diensten antwoorden.
Tests: `npm test`.
