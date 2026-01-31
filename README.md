# Riskcard

**Riskcard** turns a wallet into a shareable **risk card**: risk score, exposure map, drawdown guardrails, and a public “seatbelt” badge.

## Why it’s viral
- Shareable card (PNG) for X/Discord
- Streaks (e.g., 30 days without >10% drawdown)
- Simple, visual risk score

## Supported (MVP)
- **Ethereum** (Ethplorer by default, Covalent when `COVALENT_KEY` is set)
- **Base, Arbitrum, Polygon** (Covalent)
- **Solana** (Solscan + Coingecko prices)
- **Polymarket** (experimental; API fallback)

## Quickstart
```bash
npm install
cp .env.example .env # set COVALENT_KEY if you want Base/Arbitrum/Polygon (and better ETH data)
npm run dev
```
Open: http://localhost:3000

### Environment
- `COVALENT_KEY`: Optional for Ethereum, **required** for Base/Arbitrum/Polygon. Grab a free key from Covalent and paste it into `.env`. Requests without the key return a helpful error instead of failing silently.

## API
`GET /api/portfolio?chain=eth|base|arbitrum|polygon|sol|poly&address=...`

## Notes
- **Keys optional**: ETH works without a key via Ethplorer. Base/Arbitrum/Polygon call Covalent, so they error until `COVALENT_KEY` is configured.
- Polymarket endpoints can change; see `/api/portfolio?chain=poly` for fallback behavior.

## Roadmap
- Multi‑EVM chains (Polygon, Base, Arbitrum) with optional API keys
- Guardrails (max drawdown, max position) + alerts
- Social feed & streak leaderboard

## Disclaimer
This is analytics software. Not financial advice.
