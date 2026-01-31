import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;
const COVALENT_KEY = process.env.COVALENT_KEY?.trim();

const COVALENT_CHAINS = {
  eth: 1,
  base: 8453,
  arbitrum: 42161,
  polygon: 137,
};
const MULTI_EVM_ONLY = new Set(['base', 'arbitrum', 'polygon']);

app.use(express.static(path.join(__dirname, 'public')));

const STABLES = new Set(['USDC','USDT','DAI','USDP','TUSD','FRAX','LUSD','BUSD']);

function calcRisk(assets) {
  const total = assets.reduce((s,a)=>s+a.usd,0);
  if (total === 0) return { score: 50, warnings:['No priced assets'], insights:[] };
  const sorted = [...assets].sort((a,b)=>b.usd-a.usd);
  const topShare = sorted[0].usd / total;
  const stableUsd = assets.filter(a=>STABLES.has(a.symbol)).reduce((s,a)=>s+a.usd,0);
  const stableRatio = stableUsd / total;

  let score = 50;
  const warnings = [];
  const insights = [];

  if (topShare > 0.6) { score -= 15; warnings.push('High concentration in top asset'); }
  if (topShare < 0.35) { score += 5; insights.push('Healthy diversification'); }

  if (stableRatio < 0.2) { score -= 10; warnings.push('Low stablecoin buffer'); }
  if (stableRatio > 0.5) { score += 10; insights.push('Strong stablecoin buffer'); }

  if (assets.length < 3) { score -= 10; warnings.push('Few positions'); }
  if (assets.length > 8) { score += 5; insights.push('Wide exposure'); }

  score = Math.max(0, Math.min(100, score));
  return { score, warnings, insights, totalUsd: total, topShare, stableRatio };
}

async function fetchJson(url, opts={}) {
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function friendlyErrorMessage(err) {
  if (err?.friendlyMessage) return err.friendlyMessage;
  const msg = err?.message || '';
  if (!msg) return 'Unable to load portfolio right now. Please try again later.';
  if (msg.startsWith('HTTP')) return 'Upstream data provider error. Please try again later.';
  if (/fetch failed/i.test(msg)) return 'Network error. Please try again later.';
  return msg;
}

async function getCovalentPortfolio(chain, address) {
  if (!COVALENT_KEY) {
    const err = new Error('Set COVALENT_KEY to analyze Base, Arbitrum, or Polygon wallets.');
    err.friendlyMessage = err.message;
    throw err;
  }
  const chainId = COVALENT_CHAINS[chain];
  if (!chainId) throw new Error('Unsupported Covalent chain');
  const url = `https://api.covalenthq.com/v1/${chainId}/address/${address}/balances_v2/?key=${encodeURIComponent(COVALENT_KEY)}&quote-currency=USD&nft=false`; // Covalent balances
  const covalent = await fetchJson(url);
  if (covalent.error) {
    const err = new Error(covalent.error_message || 'Covalent API error');
    err.friendlyMessage = err.message;
    throw err;
  }
  const items = covalent.data?.items || [];
  const assets = items.map(item => {
    const decimals = Number(item.contract_decimals || 0);
    const balance = Number(item.balance || 0);
    const amount = decimals ? balance / 10 ** decimals : balance;
    const usd = Number(item.quote ?? (amount * (item.quote_rate || 0)));
    const symbol = item.contract_ticker_symbol || item.contract_name || 'Token';
    return { symbol, amount, usd };
  }).filter(a => a.usd > 0);
  const risk = calcRisk(assets);
  return { chain, address, assets, ...risk };
}

async function getEthPortfolio(address) {
  if (COVALENT_KEY) return getCovalentPortfolio('eth', address);
  const data = await fetchJson(`https://api.ethplorer.io/getAddressInfo/${address}?apiKey=freekey`);
  const assets = [];
  if (data.ETH?.balance) {
    const ethPrice = data.ETH?.price?.rate || 0;
    assets.push({ symbol: 'ETH', amount: data.ETH.balance, usd: data.ETH.balance * ethPrice });
  }
  const tokens = data.tokens || [];
  for (const t of tokens) {
    const info = t.tokenInfo || {};
    const decimals = Number(info.decimals || 0);
    const amount = decimals ? (t.balance / 10**decimals) : t.balance;
    const price = info.price?.rate || 0;
    const usd = amount * price;
    if (usd > 0) assets.push({ symbol: info.symbol || 'TOKEN', amount, usd });
  }
  const risk = calcRisk(assets);
  return { chain:'eth', address, assets, ...risk };
}

async function getSolPortfolio(address) {
  // token accounts
  const tokens = await fetchJson(`https://public-api.solscan.io/account/tokens?address=${address}`);
  const mints = tokens.map(t=>t.tokenAddress);

  // price map via coingecko
  const priceMap = {};
  const chunk = (arr, n) => arr.length? [arr.slice(0,n), ...chunk(arr.slice(n),n)] : [];
  for (const c of chunk(mints, 50)) {
    const ids = c.join(',');
    const priceUrl = `https://api.coingecko.com/api/v3/simple/token_price/solana?contract_addresses=${ids}&vs_currencies=usd`;
    const prices = await fetchJson(priceUrl);
    Object.assign(priceMap, prices);
  }

  const assets = tokens.map(t => {
    const amount = Number(t.tokenAmount?.uiAmount || 0);
    const price = priceMap[t.tokenAddress]?.usd || 0;
    return { symbol: t.tokenSymbol || 'SPL', amount, usd: amount * price };
  }).filter(a => a.usd > 0);

  // SOL balance via JSON-RPC
  const rpcBody = { jsonrpc:'2.0', id:1, method:'getBalance', params:[address] };
  const rpcRes = await fetchJson('https://api.mainnet-beta.solana.com', {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(rpcBody)
  });
  const lamports = rpcRes?.result?.value || 0;
  // SOL price via coingecko
  const solPrice = (await fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd'))?.solana?.usd || 0;
  if (lamports > 0) assets.push({ symbol:'SOL', amount: lamports/1e9, usd: (lamports/1e9) * solPrice });

  const risk = calcRisk(assets);
  return { chain:'sol', address, assets, ...risk };
}

async function getPolyPortfolio(address) {
  // Try Polymarket Gamma API
  let positions = [];
  try {
    const gamma = await fetchJson(`https://gamma-api.polymarket.com/positions?user=${address}`);
    positions = gamma?.positions || gamma || [];
  } catch (e) {
    try {
      const clob = await fetchJson(`https://clob.polymarket.com/positions?user=${address}`);
      positions = clob?.positions || clob || [];
    } catch (e2) {
      return { chain:'poly', address, assets:[], score:50, warnings:['Polymarket data not available'], insights:[] };
    }
  }

  const assets = positions.map(p => {
    const symbol = p.market?.question || p.market?.title || p.market_id || 'Market';
    const usd = Number(p.value || p.usd_value || (p.size && p.avg_price ? p.size * p.avg_price : 0));
    return { symbol, amount: Number(p.size || 0), usd };
  }).filter(a => a.usd > 0);

  const risk = calcRisk(assets);
  return { chain:'poly', address, assets, ...risk };
}

app.get('/api/portfolio', async (req, res) => {
  const { chain, address } = req.query;
  if (!chain || !address) return res.status(400).json({ error:'chain and address required' });
  if (MULTI_EVM_ONLY.has(chain) && !COVALENT_KEY) {
    return res.status(400).json({ error:'Set COVALENT_KEY to analyze Base, Arbitrum, or Polygon wallets.' });
  }
  try {
    if (chain === 'eth') return res.json(await getEthPortfolio(address));
    if (MULTI_EVM_ONLY.has(chain)) return res.json(await getCovalentPortfolio(chain, address));
    if (chain === 'sol') return res.json(await getSolPortfolio(address));
    if (chain === 'poly') return res.json(await getPolyPortfolio(address));
    return res.status(400).json({ error:'That chain is not supported yet.' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: friendlyErrorMessage(e) });
  }
});

app.listen(PORT, () => {
  console.log(`Riskcard running on http://localhost:${PORT}`);
});
