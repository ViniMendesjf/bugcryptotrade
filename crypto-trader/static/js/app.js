// ── Estado global ─────────────────────────────────────────────────────────────
let state = {
  par: 'BTC/USDT',
  tf: '1h',
  lim: 150,
  autenticado: false,
  tipoOrdem: 'mercado',
  precoAtual: 0,
  tradesData: [],
};

// ── Gráficos ──────────────────────────────────────────────────────────────────
let chartMain, chartRsi, chartMacd;
let seriesCandle, seriesBBup, seriesBBmid, seriesBBdn, seriesMA20, seriesMA50;
let seriesRsi, seriesMacd, seriesMacdSig, seriesMacdHist;

const CHART_OPTS = (height) => ({
  width: 0,
  height,
  layout: { background: { color: '#0d0f12' }, textColor: '#5a6070' },
  grid: { vertLines: { color: '#1e2228' }, horzLines: { color: '#1e2228' } },
  crosshair: { mode: 1 },
  rightPriceScale: { borderColor: '#1e2228' },
  timeScale: { borderColor: '#1e2228', timeVisible: true, secondsVisible: false },
  handleScroll: true,
  handleScale: true,
});

function initCharts() {
  const container = document.getElementById('chart-container');
  const rsiContainer = document.getElementById('rsi-container');
  const macdContainer = document.getElementById('macd-container');

  chartMain = LightweightCharts.createChart(container, CHART_OPTS(320));
  chartRsi  = LightweightCharts.createChart(rsiContainer, { ...CHART_OPTS(90), timeScale: { visible: false } });
  chartMacd = LightweightCharts.createChart(macdContainer, CHART_OPTS(90));

  // Candle
  seriesCandle = chartMain.addCandlestickSeries({
    upColor: '#22c97a', downColor: '#e84040',
    borderUpColor: '#22c97a', borderDownColor: '#e84040',
    wickUpColor: '#22c97a', wickDownColor: '#e84040',
  });

  // Bollinger
  seriesBBup  = chartMain.addLineSeries({ color: 'rgba(100,120,255,0.35)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
  seriesBBmid = chartMain.addLineSeries({ color: 'rgba(100,120,255,0.2)',  lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
  seriesBBdn  = chartMain.addLineSeries({ color: 'rgba(100,120,255,0.35)', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });

  // MAs
  seriesMA20 = chartMain.addLineSeries({ color: '#e8a020', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  seriesMA50 = chartMain.addLineSeries({ color: '#40a0ff', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });

  // RSI
  seriesRsi = chartRsi.addLineSeries({ color: '#c040e0', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: true });
  chartRsi.addLineSeries({ color: '#e84040', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData([]);
  chartRsi.addLineSeries({ color: '#22c97a', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false }).setData([]);

  // MACD
  seriesMacdHist = chartMacd.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
  seriesMacd    = chartMacd.addLineSeries({ color: '#40a0ff', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
  seriesMacdSig = chartMacd.addLineSeries({ color: '#e8a020', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });

  // Sync time scales
  chartMain.timeScale().subscribeVisibleLogicalRangeChange(range => {
    if (range) {
      chartRsi.timeScale().setVisibleLogicalRange(range);
      chartMacd.timeScale().setVisibleLogicalRange(range);
    }
  });

  // Resize
  new ResizeObserver(() => {
    const w = container.clientWidth;
    chartMain.resize(w, 320);
    chartRsi.resize(w, 90);
    chartMacd.resize(w, 90);
  }).observe(container);
}

// ── Indicadores técnicos ──────────────────────────────────────────────────────
function calcRSI(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  if (closes.length < period + 1) return result;
  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gains += d; else losses -= d;
  }
  let avgGain = gains / period, avgLoss = losses / period;
  result[period] = 100 - 100 / (1 + avgGain / (avgLoss || 1e-10));
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    result[i] = 100 - 100 / (1 + avgGain / (avgLoss || 1e-10));
  }
  return result;
}

function calcEMA(values, period) {
  const k = 2 / (period + 1);
  const ema = new Array(values.length).fill(null);
  let start = -1;
  for (let i = 0; i < values.length; i++) {
    if (values[i] !== null) { start = i; break; }
  }
  if (start < 0) return ema;
  ema[start] = values[start];
  for (let i = start + 1; i < values.length; i++) {
    ema[i] = values[i] * k + ema[i - 1] * (1 - k);
  }
  return ema;
}

function calcMACD(closes, fast = 12, slow = 26, signal = 9) {
  const emaF = calcEMA(closes, fast);
  const emaS = calcEMA(closes, slow);
  const macd = closes.map((_, i) => emaF[i] !== null && emaS[i] !== null ? emaF[i] - emaS[i] : null);
  const sig = calcEMA(macd, signal);
  const hist = macd.map((v, i) => v !== null && sig[i] !== null ? v - sig[i] : null);
  return { macd, sig, hist };
}

function calcBB(closes, period = 20, mult = 2) {
  const up = [], mid = [], dn = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) { up.push(null); mid.push(null); dn.push(null); continue; }
    const slice = closes.slice(i - period + 1, i + 1);
    const m = slice.reduce((a, b) => a + b) / period;
    const std = Math.sqrt(slice.reduce((a, b) => a + (b - m) ** 2, 0) / period);
    up.push(m + mult * std); mid.push(m); dn.push(m - mult * std);
  }
  return { up, mid, dn };
}

function calcMA(closes, period) {
  return closes.map((_, i) => i < period - 1 ? null : closes.slice(i - period + 1, i + 1).reduce((a, b) => a + b) / period);
}

// ── Sinal ─────────────────────────────────────────────────────────────────────
function gerarSinal(closes, rsiArr, macdObj, bbObj, ma20Arr, ma50Arr) {
  const n = closes.length - 1;
  const rsi = rsiArr[n];
  const macdVal = macdObj.macd[n], sigVal = macdObj.sig[n];
  const macdPrev = macdObj.macd[n - 1], sigPrev = macdObj.sig[n - 1];
  const preco = closes[n];
  const bu = bbObj.up[n], bd = bbObj.dn[n];
  const ma20 = ma20Arr[n], ma50 = ma50Arr[n];

  let score = 0;
  const details = [];

  if (rsi !== null) {
    if (rsi < 35)      { score += 1; details.push({ txt: `RSI ${rsi.toFixed(1)} — sobrevendido`, cls: 'pos' }); }
    else if (rsi > 65) { score -= 1; details.push({ txt: `RSI ${rsi.toFixed(1)} — sobrecomprado`, cls: 'neg' }); }
    else               {             details.push({ txt: `RSI ${rsi.toFixed(1)} — neutro`, cls: '' }); }
  }

  if (macdVal !== null && sigVal !== null && macdPrev !== null && sigPrev !== null) {
    if (macdVal > sigVal && macdPrev <= sigPrev) { score += 1; details.push({ txt: 'MACD cruzou para cima', cls: 'pos' }); }
    else if (macdVal < sigVal && macdPrev >= sigPrev) { score -= 1; details.push({ txt: 'MACD cruzou para baixo', cls: 'neg' }); }
    else { details.push({ txt: `MACD ${macdVal > sigVal ? 'acima' : 'abaixo'} do sinal`, cls: '' }); }
  }

  if (bu !== null && bd !== null) {
    if (preco < bd)      { score += 1; details.push({ txt: 'Preço abaixo da Banda inferior', cls: 'pos' }); }
    else if (preco > bu) { score -= 1; details.push({ txt: 'Preço acima da Banda superior', cls: 'neg' }); }
    else                 {             details.push({ txt: 'Preço dentro das Bandas', cls: '' }); }
  }

  if (ma20 !== null && ma50 !== null) {
    if (preco > ma20 && ma20 > ma50)      { score += 1; details.push({ txt: 'Preço acima MA20 e MA50', cls: 'pos' }); }
    else if (preco < ma20 && ma20 < ma50) { score -= 1; details.push({ txt: 'Preço abaixo MA20 e MA50', cls: 'neg' }); }
    else                                  {             details.push({ txt: 'MAs sem tendência clara', cls: '' }); }
  }

  const decisao = score >= 2 ? 'BOM PARA COMPRAR' : score <= -2 ? 'NÃO COMPRAR' : 'NEUTRO';
  return { decisao, score, details, rsi, macdVal, ma20, ma50, bu, bd };
}

// ── Carregar dados ────────────────────────────────────────────────────────────
async function carregarCandles() {
  const sim = state.par.replace('/', '-');
  const res = await fetch(`/api/candles/${sim}?tf=${state.tf}&lim=${state.lim}`);
  const data = await res.json();
  if (!data.ok) return;

  const candles = data.candles;
  const times   = candles.map(c => Math.floor(c[0] / 1000));
  const opens   = candles.map(c => c[1]);
  const highs   = candles.map(c => c[2]);
  const lows    = candles.map(c => c[3]);
  const closes  = candles.map(c => c[4]);

  // Candle series
  seriesCandle.setData(candles.map((c, i) => ({
    time: times[i], open: opens[i], high: highs[i], low: lows[i], close: closes[i]
  })));

  // Indicators
  const rsiArr  = calcRSI(closes);
  const macdObj = calcMACD(closes);
  const bbObj   = calcBB(closes);
  const ma20Arr = calcMA(closes, 20);
  const ma50Arr = calcMA(closes, 50);

  const toSeries = (arr) => arr.map((v, i) => v !== null ? { time: times[i], value: v } : null).filter(Boolean);

  seriesBBup.setData(toSeries(bbObj.up));
  seriesBBmid.setData(toSeries(bbObj.mid));
  seriesBBdn.setData(toSeries(bbObj.dn));
  seriesMA20.setData(toSeries(ma20Arr));
  seriesMA50.setData(toSeries(ma50Arr));
  seriesRsi.setData(toSeries(rsiArr));

  seriesMacd.setData(toSeries(macdObj.macd));
  seriesMacdSig.setData(toSeries(macdObj.sig));
  seriesMacdHist.setData(macdObj.hist.map((v, i) => v !== null ? {
    time: times[i], value: v, color: v >= 0 ? '#22c97a' : '#e84040'
  } : null).filter(Boolean));

  // RSI ref lines
  if (times.length > 0) {
    const t0 = times[0], t1 = times[times.length - 1];
    chartRsi.addLineSeries({ color: '#e84040', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false })
      .setData([{ time: t0, value: 70 }, { time: t1, value: 70 }]);
    chartRsi.addLineSeries({ color: '#22c97a', lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false })
      .setData([{ time: t0, value: 30 }, { time: t1, value: 30 }]);
  }

  // Signal
  const sig = gerarSinal(closes, rsiArr, macdObj, bbObj, ma20Arr, ma50Arr);
  atualizarSinal(sig);

  // Indicator values
  const n = closes.length - 1;
  setInd('ind-rsi',  sig.rsi !== null ? sig.rsi.toFixed(1) : '—', sig.rsi > 65 ? 'neg' : sig.rsi < 35 ? 'pos' : 'neu');
  setInd('ind-macd', sig.macdVal !== null ? sig.macdVal.toFixed(4) : '—', sig.macdVal > 0 ? 'pos' : 'neg');
  setInd('ind-ma20', sig.ma20 !== null ? '$' + fmt(sig.ma20) : '—', closes[n] > sig.ma20 ? 'pos' : 'neg');
  setInd('ind-ma50', sig.ma50 !== null ? '$' + fmt(sig.ma50) : '—', '');
  setInd('ind-bbu',  sig.bu !== null ? '$' + fmt(sig.bu) : '—', 'neu');
  setInd('ind-bbd',  sig.bd !== null ? '$' + fmt(sig.bd) : '—', 'neu');
}

function atualizarSinal(sig) {
  const el = document.getElementById('signal-value');
  const panel = document.getElementById('signal-panel');
  const score = document.getElementById('signal-score');
  const details = document.getElementById('signal-details');

  el.textContent = sig.decisao;
  score.textContent = `Score: ${sig.score > 0 ? '+' : ''}${sig.score} / 4 indicadores`;

  el.className = 'signal-value';
  panel.style.borderColor = '';
  if (sig.decisao === 'BOM PARA COMPRAR') {
    el.classList.add('pos');
    panel.style.borderColor = '#22c97a';
    panel.style.boxShadow = '0 0 20px rgba(34,201,122,0.08)';
  } else if (sig.decisao === 'NÃO COMPRAR') {
    el.classList.add('neg');
    panel.style.borderColor = '#e84040';
    panel.style.boxShadow = '0 0 20px rgba(232,64,64,0.08)';
  } else {
    el.classList.add('neu');
    panel.style.borderColor = '#e8a020';
    panel.style.boxShadow = '0 0 20px rgba(232,160,32,0.06)';
  }

  details.innerHTML = sig.details.map(d =>
    `<div class="signal-det-row ${d.cls}">${d.txt}</div>`
  ).join('');
}

async function carregarPreco() {
  const sim = state.par.replace('/', '-');
  const res = await fetch(`/api/preco/${sim}`);
  const data = await res.json();
  if (!data.ok) return;

  const d = data.dados;
  state.precoAtual = d.preco_atual;

  const var24 = d.variacao_24h || 0;
  const varCls = var24 >= 0 ? 'pos' : 'neg';
  const varSinal = var24 >= 0 ? '+' : '';

  document.getElementById('m-preco').textContent = '$ ' + fmt(d.preco_atual);
  setEl('m-var', `${varSinal}${var24.toFixed(2)}%`, varCls);
  setEl('m-max', '$ ' + fmt(d.maior_24h), 'pos');
  setEl('m-min', '$ ' + fmt(d.menor_24h), 'neg');

  const vol = d.volume_24h || 0;
  document.getElementById('m-vol').textContent = vol > 1e6 ? `$ ${(vol/1e6).toFixed(1)}M` : `$ ${fmt(vol)}`;

  // Ticker
  document.getElementById('ticker-par').textContent = state.par;
  document.getElementById('ticker-preco').textContent = '$ ' + fmt(d.preco_atual);
  setEl('ticker-var', `${varSinal}${var24.toFixed(2)}%`, varCls);

  // Update trade estimates
  atualizarEstimativas();

  // Update chart title
  document.getElementById('chart-title').textContent = state.par.replace('/', ' / ');
}

async function carregarOrderbook() {
  const sim = state.par.replace('/', '-');
  const res = await fetch(`/api/orderbook/${sim}`);
  const data = await res.json();
  if (!data.ok) return;

  const asksEl = document.getElementById('ob-asks');
  const bidsEl = document.getElementById('ob-bids');

  asksEl.innerHTML = [...data.asks].reverse().slice(0, 8).map(([p]) =>
    `<div class="ob-row neg">${fmt(p)}</div>`
  ).join('');

  bidsEl.innerHTML = data.bids.slice(0, 8).map(([p]) =>
    `<div class="ob-row pos">${fmt(p)}</div>`
  ).join('');
}

async function carregarTrades() {
  const res = await fetch('/api/trades');
  const data = await res.json();
  if (!data.ok) return;

  state.tradesData = data.trades;
  renderTrades(data.trades);
  renderTradesMetrics(data.resumo);
}

function renderTrades(trades) {
  const tbody = document.getElementById('trades-tbody');
  if (!trades.length) {
    tbody.innerHTML = '<tr><td colspan="9" style="text-align:center;color:var(--text2);padding:24px">Nenhum trade registrado ainda</td></tr>';
    return;
  }
  tbody.innerHTML = trades.map(t => {
    const ladoCls = t.lado === 'BUY' ? 'pos' : 'neg';
    const ladoEmoji = t.lado === 'BUY' ? '🟢' : '🔴';
    return `<tr>
      <td>${t.data || ''}</td>
      <td>${t.hora || ''}</td>
      <td>${t.par || ''}</td>
      <td class="${ladoCls}">${ladoEmoji} ${t.lado || ''}</td>
      <td>${t.tipo || ''}</td>
      <td>${Number(t.quantidade || 0).toFixed(6)}</td>
      <td>$ ${fmt(t.preco || 0)}</td>
      <td>$ ${fmt(t.valor_usdt || 0)}</td>
      <td style="color:var(--text2)">${t.nota || ''}</td>
    </tr>`;
  }).join('');
}

function renderTradesMetrics(r) {
  if (!r || !r.total_trades) return;
  document.getElementById('trades-metrics').innerHTML = `
    <div class="metric-box"><div class="metric-label">TOTAL TRADES</div><div class="metric-val">${r.total_trades}</div></div>
    <div class="metric-box"><div class="metric-label">COMPRAS</div><div class="metric-val pos">${r.compras}</div></div>
    <div class="metric-box"><div class="metric-label">VENDAS</div><div class="metric-val neg">${r.vendas}</div></div>
    <div class="metric-box"><div class="metric-label">VOLUME TOTAL</div><div class="metric-val">$ ${fmt(r.volume_total)}</div></div>
  `;
}

// ── Ordem ─────────────────────────────────────────────────────────────────────
async function executarOrdem(lado) {
  if (!state.autenticado) return;

  const valorUsdt = parseFloat(document.getElementById('buy-usdt').value) || 0;
  const qtdVenda  = parseFloat(document.getElementById('sell-qtd').value) || 0;
  const buyLim    = parseFloat(document.getElementById('buy-preco-lim').value) || state.precoAtual;
  const sellLim   = parseFloat(document.getElementById('sell-preco-lim').value) || state.precoAtual;

  const body = {
    par: state.par,
    lado,
    tipo: state.tipoOrdem,
    valor_usdt: lado === 'buy' ? valorUsdt : qtdVenda * state.precoAtual,
    preco_atual: state.precoAtual,
    preco_limite: lado === 'buy' ? buyLim : sellLim,
  };

  const msgEl = document.getElementById('trade-msg');
  msgEl.textContent = 'Executando...';
  msgEl.style.color = 'var(--text2)';

  const res = await fetch('/api/ordem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();

  if (data.sucesso) {
    msgEl.textContent = '✅ Ordem executada e registrada!';
    msgEl.style.color = 'var(--pos)';
    toast('Ordem executada!', 'ok');
    carregarTrades();
  } else {
    msgEl.textContent = '❌ ' + data.erro;
    msgEl.style.color = 'var(--neg)';
    toast(data.erro, 'err');
  }
  setTimeout(() => { msgEl.textContent = ''; }, 5000);
}

async function addTradeManual() {
  const body = {
    par: document.getElementById('m-par').value,
    lado: document.getElementById('m-lado').value,
    tipo: 'Manual',
    quantidade: document.getElementById('m-qtd').value,
    preco: document.getElementById('m-preco').value,
    nota: document.getElementById('m-nota').value,
  };
  const res = await fetch('/api/trades', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (data.ok) { toast('Trade registrado!', 'ok'); carregarTrades(); }
  else toast(data.erro, 'err');
}

function exportarCSV() {
  if (!state.tradesData.length) return toast('Sem trades para exportar', 'err');
  const cols = Object.keys(state.tradesData[0]);
  const csv = [cols.join(','), ...state.tradesData.map(r => cols.map(c => r[c] ?? '').join(','))].join('\n');
  const a = document.createElement('a');
  a.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  a.download = `bugcrypto_trades_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

function filtrarTrades() {
  let trades = [...state.tradesData];
  const fPar  = document.getElementById('f-par').value;
  const fLado = document.getElementById('f-lado').value;
  if (fPar)  trades = trades.filter(t => t.par === fPar);
  if (fLado) trades = trades.filter(t => t.lado === fLado);
  renderTrades(trades);
}

// ── UI helpers ────────────────────────────────────────────────────────────────
function setEl(id, text, cls = '') {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = 'metric-val ' + cls;
}

function setInd(id, text, cls = '') {
  const el = document.getElementById(id);
  el.textContent = text;
  el.className = 'ind-val ' + cls;
}

function fmt(n) {
  const num = parseFloat(n) || 0;
  return num.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function atualizarEstimativas() {
  const p = state.precoAtual;
  const valC = parseFloat(document.getElementById('buy-usdt').value) || 0;
  const qtdV = parseFloat(document.getElementById('sell-qtd').value) || 0;
  const moeda = state.par.split('/')[0];
  document.getElementById('buy-est').textContent = `≈ ${(valC / (p || 1)).toFixed(6)} ${moeda}`;
  document.getElementById('sell-est').textContent = `≈ $ ${fmt(qtdV * p)}`;
}

function setTipoOrdem(tipo, btn) {
  state.tipoOrdem = tipo;
  document.querySelectorAll('.trade-type-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('buy-limite-field').style.display  = tipo === 'limite' ? 'block' : 'none';
  document.getElementById('sell-limite-field').style.display = tipo === 'limite' ? 'block' : 'none';
  if (tipo === 'limite') {
    document.getElementById('buy-preco-lim').value  = (state.precoAtual * 0.99).toFixed(2);
    document.getElementById('sell-preco-lim').value = (state.precoAtual * 1.01).toFixed(2);
  }
}

function switchTab(tab) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('active'));
  document.getElementById(`tab-${tab}`).classList.add('active');
  event.target.classList.add('active');
  if (tab === 'trades') carregarTrades();
}

function toast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  setTimeout(() => el.classList.remove('show'), 3000);
}

function updateClock() {
  document.getElementById('clock').textContent = new Date().toLocaleTimeString('pt-BR');
}

async function refreshAll() {
  const icon = document.getElementById('refresh-icon');
  icon.style.transform = 'rotate(360deg)';
  icon.style.transition = 'transform 0.5s';
  setTimeout(() => { icon.style.transform = ''; icon.style.transition = ''; }, 500);

  await Promise.all([carregarPreco(), carregarCandles(), carregarOrderbook()]);
}

// ── Event listeners ───────────────────────────────────────────────────────────
document.getElementById('par-select').addEventListener('change', e => {
  state.par = e.target.value;
  refreshAll();
});

document.querySelectorAll('.tf-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tf-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.tf = btn.dataset.tf;
    carregarCandles();
  });
});

document.getElementById('candles-range').addEventListener('input', e => {
  state.lim = parseInt(e.target.value);
  document.getElementById('candles-val').textContent = state.lim;
});
document.getElementById('candles-range').addEventListener('change', () => carregarCandles());

document.getElementById('auth-toggle').addEventListener('change', e => {
  state.autenticado = e.target.checked;
  document.getElementById('btn-buy').disabled = !state.autenticado;
  document.getElementById('btn-sell').disabled = !state.autenticado;
  toast(state.autenticado ? 'Modo autenticado ativado' : 'Modo autenticado desativado', 'ok');
});

document.getElementById('buy-usdt').addEventListener('input', atualizarEstimativas);
document.getElementById('sell-qtd').addEventListener('input', atualizarEstimativas);

// ── Init ──────────────────────────────────────────────────────────────────────
initCharts();
refreshAll();
setInterval(refreshAll, 15000);
setInterval(updateClock, 1000);
updateClock();
