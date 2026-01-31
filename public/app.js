const $ = (id) => document.getElementById(id);

const chainSel = $('chain');
const addressInput = $('address');
const analyzeBtn = $('analyze');
const scoreEl = $('score');
const summaryEl = $('summary');
const gridEl = $('grid');
const downloadBtn = $('download');
const shareLink = $('share');

function fmtUsd(n){return `$${n.toLocaleString(undefined,{maximumFractionDigits:2})}`}

analyzeBtn.onclick = async () => {
  const chain = chainSel.value;
  const address = addressInput.value.trim();
  if (!address) return alert('Enter a wallet address');
  scoreEl.textContent = '…';
  summaryEl.textContent = 'Loading…';
  gridEl.innerHTML = '';

  const res = await fetch(`/api/portfolio?chain=${chain}&address=${address}`);
  const data = await res.json();
  if (data.error) {
    summaryEl.textContent = data.error;
    scoreEl.textContent = '—';
    return;
  }

  scoreEl.textContent = data.score;
  const total = data.totalUsd || 0;
  summaryEl.textContent = `Total: ${fmtUsd(total)} • Top asset ${(data.topShare*100||0).toFixed(0)}% • Stable ${(data.stableRatio*100||0).toFixed(0)}%`;

  const assets = (data.assets||[]).sort((a,b)=>b.usd-a.usd).slice(0,8);
  for (const a of assets) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = `<div>${a.symbol}</div><div>${fmtUsd(a.usd)}</div>`;
    gridEl.appendChild(row);
  }

  const text = `My Riskcard score is ${data.score}/100. Seatbelt on. 🔒`;
  shareLink.href = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
};

downloadBtn.onclick = async () => {
  const card = $('card');
  const canvas = await html2canvas(card, { backgroundColor: '#121826' });
  const link = document.createElement('a');
  link.download = 'riskcard.png';
  link.href = canvas.toDataURL('image/png');
  link.click();
};
