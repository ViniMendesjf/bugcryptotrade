// ── Estado ────────────────────────────────────────────────────────────────────
const state = {
  par: 'BTC/USDT', tf: '1h', lim: 150,
  autenticado: false, tipoOrdem: 'mercado',
  preco: 0, tradesData: [], alertas: [],
};

// ── Charts ────────────────────────────────────────────────────────────────────
let chartMain, chartRsi, chartMacd, chartHist;
let seriesCandle, seriesBBup, seriesBBmid, seriesBBdn, seriesMA20, seriesMA50;
let seriesRsi, seriesMacd, seriesMacdSig, seriesMacdHist;

const CHART_OPTS = (h) => ({
  width: 0, height: h,
  layout: { background: { color: '#0d0f12' }, textColor: '#5a6070' },
  grid: { vertLines: { color: '#1e2228' }, horzLines: { color: '#1e2228' } },
  crosshair: { mode: 1 },
  rightPriceScale: { borderColor: '#1e2228' },
  timeScale: { borderColor: '#1e2228', timeVisible: true, secondsVisible: false },
});

function initCharts() {
  const cc = document.getElementById('chart-container');
  const rc = document.getElementById('rsi-container');
  const mc = document.getElementById('macd-container');

  chartMain = LightweightCharts.createChart(cc, CHART_OPTS(300));
  chartRsi  = LightweightCharts.createChart(rc, { ...CHART_OPTS(80), timeScale: { visible: false } });
  chartMacd = LightweightCharts.createChart(mc, CHART_OPTS(80));

  seriesCandle = chartMain.addCandlestickSeries({ upColor:'#22c97a', downColor:'#e84040', borderUpColor:'#22c97a', borderDownColor:'#e84040', wickUpColor:'#22c97a', wickDownColor:'#e84040' });
  seriesBBup   = chartMain.addLineSeries({ color:'rgba(100,120,255,0.35)', lineWidth:1, lineStyle:2, priceLineVisible:false, lastValueVisible:false });
  seriesBBmid  = chartMain.addLineSeries({ color:'rgba(100,120,255,0.15)', lineWidth:1, lineStyle:2, priceLineVisible:false, lastValueVisible:false });
  seriesBBdn   = chartMain.addLineSeries({ color:'rgba(100,120,255,0.35)', lineWidth:1, lineStyle:2, priceLineVisible:false, lastValueVisible:false });
  seriesMA20   = chartMain.addLineSeries({ color:'#e8a020', lineWidth:1.5, priceLineVisible:false, lastValueVisible:false });
  seriesMA50   = chartMain.addLineSeries({ color:'#40a0ff', lineWidth:1.5, priceLineVisible:false, lastValueVisible:false });

  seriesRsi     = chartRsi.addLineSeries({ color:'#c040e0', lineWidth:1.5, priceLineVisible:false });
  seriesMacdHist = chartMacd.addHistogramSeries({ priceLineVisible:false, lastValueVisible:false });
  seriesMacd    = chartMacd.addLineSeries({ color:'#40a0ff', lineWidth:1.5, priceLineVisible:false, lastValueVisible:false });
  seriesMacdSig = chartMacd.addLineSeries({ color:'#e8a020', lineWidth:1.5, priceLineVisible:false, lastValueVisible:false });

  chartMain.timeScale().subscribeVisibleLogicalRangeChange(r => {
    if (r) { chartRsi.timeScale().setVisibleLogicalRange(r); chartMacd.timeScale().setVisibleLogicalRange(r); }
  });

  new ResizeObserver(() => {
    const w = cc.clientWidth;
    chartMain.resize(w, 300); chartRsi.resize(w, 80); chartMacd.resize(w, 80);
  }).observe(cc);
}

// ── Indicadores ───────────────────────────────────────────────────────────────
function calcRSI(closes, p=14) {
  const r = new Array(closes.length).fill(null);
  if (closes.length < p+1) return r;
  let g=0, l=0;
  for (let i=1; i<=p; i++) { const d=closes[i]-closes[i-1]; if(d>0) g+=d; else l-=d; }
  let ag=g/p, al=l/p;
  r[p] = 100 - 100/(1+ag/(al||1e-10));
  for (let i=p+1; i<closes.length; i++) {
    const d=closes[i]-closes[i-1];
    ag=(ag*(p-1)+Math.max(d,0))/p; al=(al*(p-1)+Math.max(-d,0))/p;
    r[i]=100-100/(1+ag/(al||1e-10));
  }
  return r;
}

function calcEMA(vals, p) {
  const k=2/(p+1), ema=new Array(vals.length).fill(null);
  let s=-1;
  for (let i=0; i<vals.length; i++) { if(vals[i]!==null){s=i;break;} }
  if (s<0) return ema;
  ema[s]=vals[s];
  for (let i=s+1; i<vals.length; i++) ema[i]=vals[i]*k+ema[i-1]*(1-k);
  return ema;
}

function calcMACD(closes, f=12, sl=26, sg=9) {
  const ef=calcEMA(closes,f), es=calcEMA(closes,sl);
  const macd=closes.map((_,i)=>ef[i]!==null&&es[i]!==null?ef[i]-es[i]:null);
  const sig=calcEMA(macd,sg);
  return { macd, sig, hist:macd.map((v,i)=>v!==null&&sig[i]!==null?v-sig[i]:null) };
}

function calcBB(closes, p=20, m=2) {
  const up=[],mid=[],dn=[];
  for (let i=0; i<closes.length; i++) {
    if (i<p-1){up.push(null);mid.push(null);dn.push(null);continue;}
    const s=closes.slice(i-p+1,i+1), avg=s.reduce((a,b)=>a+b)/p;
    const std=Math.sqrt(s.reduce((a,b)=>a+(b-avg)**2,0)/p);
    up.push(avg+m*std); mid.push(avg); dn.push(avg-m*std);
  }
  return {up,mid,dn};
}

function calcMA(closes, p) {
  return closes.map((_,i)=>i<p-1?null:closes.slice(i-p+1,i+1).reduce((a,b)=>a+b)/p);
}

// ── Sinal ─────────────────────────────────────────────────────────────────────
function gerarSinal(closes, rsiArr, macdObj, bbObj, ma20Arr, ma50Arr) {
  const n=closes.length-1;
  const rsi=rsiArr[n], mv=macdObj.macd[n], sv=macdObj.sig[n];
  const mp=macdObj.macd[n-1], sp=macdObj.sig[n-1];
  const p=closes[n], bu=bbObj.up[n], bd=bbObj.dn[n];
  const ma20=ma20Arr[n], ma50=ma50Arr[n];
  let score=0; const details=[];

  if (rsi!==null) {
    if (rsi<35)      {score+=1;details.push({txt:`RSI ${rsi.toFixed(1)} — sobrevendido`,cls:'pos'});}
    else if (rsi>65) {score-=1;details.push({txt:`RSI ${rsi.toFixed(1)} — sobrecomprado`,cls:'neg'});}
    else             {         details.push({txt:`RSI ${rsi.toFixed(1)} — neutro`,cls:''});}
  }
  if (mv!==null&&sv!==null&&mp!==null&&sp!==null) {
    if (mv>sv&&mp<=sp)      {score+=1;details.push({txt:'MACD cruzou para cima',cls:'pos'});}
    else if (mv<sv&&mp>=sp) {score-=1;details.push({txt:'MACD cruzou para baixo',cls:'neg'});}
    else                    {         details.push({txt:`MACD ${mv>sv?'acima':'abaixo'} do sinal`,cls:''});}
  }
  if (bu!==null&&bd!==null) {
    if (p<bd)      {score+=1;details.push({txt:'Preço abaixo da Banda inferior',cls:'pos'});}
    else if (p>bu) {score-=1;details.push({txt:'Preço acima da Banda superior',cls:'neg'});}
    else           {         details.push({txt:'Preço dentro das Bandas',cls:''});}
  }
  if (ma20!==null&&ma50!==null) {
    if (p>ma20&&ma20>ma50)      {score+=1;details.push({txt:'Preço acima MA20 e MA50',cls:'pos'});}
    else if (p<ma20&&ma20<ma50) {score-=1;details.push({txt:'Preço abaixo MA20 e MA50',cls:'neg'});}
    else                        {         details.push({txt:'MAs sem tendência clara',cls:''});}
  }
  const decisao = score>=2?'BOM PARA COMPRAR':score<=-2?'NÃO COMPRAR':'NEUTRO';
  return {decisao,score,details,rsi,mv,p,bu,bd,ma20,ma50};
}

// ── Dados ─────────────────────────────────────────────────────────────────────
async function carregarCandles() {
  const sim=state.par.replace('/','_');
  const r=await fetch(`/api/candles/${sim}?tf=${state.tf}&lim=${state.lim}`);
  const data=await r.json(); if(!data.ok) return;

  const C=data.candles;
  const times=C.map(c=>Math.floor(c[0]/1000));
  const closes=C.map(c=>c[4]);

  seriesCandle.setData(C.map((c,i)=>({time:times[i],open:c[1],high:c[2],low:c[3],close:c[4]})));

  const rsiArr=calcRSI(closes), macdObj=calcMACD(closes);
  const bbObj=calcBB(closes), ma20Arr=calcMA(closes,20), ma50Arr=calcMA(closes,50);
  const toS=arr=>arr.map((v,i)=>v!==null?{time:times[i],value:v}:null).filter(Boolean);

  seriesBBup.setData(toS(bbObj.up)); seriesBBmid.setData(toS(bbObj.mid)); seriesBBdn.setData(toS(bbObj.dn));
  seriesMA20.setData(toS(ma20Arr)); seriesMA50.setData(toS(ma50Arr));
  seriesRsi.setData(toS(rsiArr));
  seriesMacd.setData(toS(macdObj.macd)); seriesMacdSig.setData(toS(macdObj.sig));
  seriesMacdHist.setData(macdObj.hist.map((v,i)=>v!==null?{time:times[i],value:v,color:v>=0?'#22c97a':'#e84040'}:null).filter(Boolean));

  const sig=gerarSinal(closes,rsiArr,macdObj,bbObj,ma20Arr,ma50Arr);
  renderSinal(sig);

  const n=closes.length-1;
  setInd('ind-rsi', sig.rsi!==null?sig.rsi.toFixed(1):'—', sig.rsi>65?'neg':sig.rsi<35?'pos':'neu');
  setInd('ind-macd', sig.mv!==null?sig.mv.toFixed(4):'—', sig.mv>0?'pos':'neg');
  setInd('ind-ma20', sig.ma20!==null?'$'+fmt(sig.ma20):'—', closes[n]>sig.ma20?'pos':'neg');
  setInd('ind-ma50', sig.ma50!==null?'$'+fmt(sig.ma50):'—', '');
  setInd('ind-bbu', sig.bu!==null?'$'+fmt(sig.bu):'—', 'neu');
  setInd('ind-bbd', sig.bd!==null?'$'+fmt(sig.bd):'—', 'neu');

  // Piscar indicador AO VIVO
  const badge=document.getElementById('chart-live');
  badge.style.opacity='0.3';
  setTimeout(()=>badge.style.opacity='1',200);
}

async function carregarPreco() {
  const sim=state.par.replace('/','_');
  const r=await fetch(`/api/preco/${sim}`);
  const data=await r.json(); if(!data.ok) return;
  const d=data.dados; state.preco=d.preco_atual;
  const v=d.variacao_24h||0, vc=v>=0?'pos':'neg', vs=v>=0?'+':'';

  document.getElementById('m-preco').textContent='$ '+fmt(d.preco_atual);
  setMetric('m-var',`${vs}${v.toFixed(2)}%`,vc);
  setMetric('m-max','$ '+fmt(d.maior_24h),'pos');
  setMetric('m-min','$ '+fmt(d.menor_24h),'neg');
  const vol=d.volume_24h||0;
  document.getElementById('m-vol').textContent=vol>1e6?`$ ${(vol/1e6).toFixed(1)}M`:`$ ${fmt(vol)}`;

  document.getElementById('ticker-par').textContent=state.par;
  document.getElementById('ticker-preco').textContent='$ '+fmt(d.preco_atual);
  document.getElementById('ticker-var').textContent=`${vs}${v.toFixed(2)}%`;
  document.getElementById('ticker-var').className='ticker-var '+vc;
  document.getElementById('chart-title').textContent=state.par.replace('/',' / ');

  atualizarEst();

  // Checar alertas
  checarAlertas(d.preco_atual);
}

async function carregarOrderbook() {
  const sim=state.par.replace('/','_');
  const r=await fetch(`/api/orderbook/${sim}`);
  const data=await r.json(); if(!data.ok) return;
  document.getElementById('ob-asks').innerHTML=[...data.asks].reverse().slice(0,8).map(([p])=>`<div class="ob-row neg">${fmt(p)}</div>`).join('');
  document.getElementById('ob-bids').innerHTML=data.bids.slice(0,8).map(([p])=>`<div class="ob-row pos">${fmt(p)}</div>`).join('');
}

async function carregarCoinGecko() {
  const sim=state.par.replace('/','_');
  const r=await fetch(`/api/coingecko/${sim}`);
  const data=await r.json();
  const nome=state.par.split('/')[0];
  document.getElementById('cg-title').textContent=`DADOS — ${nome}`;

  if (!data.ok) {
    document.getElementById('cg-dados').innerHTML=`<div class="ind-row"><span class="ind-name" style="color:var(--text2)">CoinGecko indisponível (limite). Aguarde.</span></div>`;
    return;
  }
  const d=data.dados;
  const mc=d.market_cap, mcF=mc>1e9?`$ ${(mc/1e9).toFixed(2)}B`:`$ ${(mc/1e6).toFixed(1)}M`;
  const supply=d.circulating_supply>0?Number(d.circulating_supply).toLocaleString('pt-BR',{maximumFractionDigits:0}):'—';
  const athC=d.ath_change, athCls=athC>=0?'pos':'neg';
  document.getElementById('cg-dados').innerHTML=`
    <div class="ind-row"><span class="ind-name">RANKING</span><span class="ind-val">#${d.rank}</span></div>
    <div class="ind-row"><span class="ind-name">MARKET CAP</span><span class="ind-val">${mcF}</span></div>
    <div class="ind-row"><span class="ind-name">ATH</span><span class="ind-val">$ ${fmt(d.ath)}</span></div>
    <div class="ind-row"><span class="ind-name">DIST. ATH</span><span class="ind-val ${athCls}">${athC.toFixed(1)}%</span></div>
    <div class="ind-row"><span class="ind-name">SUPPLY CIRCULANTE</span><span class="ind-val" style="font-size:10px">${supply}</span></div>
  `;

  // Sentimento
  const up=d.sentiment_up||0, dn=d.sentiment_dn||0;
  document.getElementById('sent-fill').style.width=`${up}%`;
  document.getElementById('sent-up').textContent=`${up.toFixed(0)}% Otimistas`;
  document.getElementById('sent-dn').textContent=`${dn.toFixed(0)}% Pessimistas`;
  const v=document.getElementById('sent-verdict');
  if (up>65) { v.textContent='COMUNIDADE OTIMISTA'; v.className='sentiment-verdict pos'; }
  else if (up<40) { v.textContent='COMUNIDADE PESSIMISTA'; v.className='sentiment-verdict neg'; }
  else { v.textContent='SENTIMENTO NEUTRO'; v.className='sentiment-verdict neu'; }
}

async function carregarGlobal() {
  const r=await fetch('/api/coingecko/global');
  const data=await r.json(); if(!data.ok) return;
  const d=data.dados;
  const mcT=d.total_market_cap>1e12?`$ ${(d.total_market_cap/1e12).toFixed(2)}T`:`$ ${(d.total_market_cap/1e9).toFixed(0)}B`;
  const mcC=d.market_cap_change>=0?'pos':'neg', mcS=d.market_cap_change>=0?'+':'';

  document.getElementById('global-dados').innerHTML=`
    <div class="ind-row"><span class="ind-name">CAP. TOTAL</span><span class="ind-val">${mcT}</span></div>
    <div class="ind-row"><span class="ind-name">VARIAÇÃO 24H</span><span class="ind-val ${mcC}">${mcS}${d.market_cap_change.toFixed(2)}%</span></div>
    <div class="ind-row"><span class="ind-name">CRIPTOS ATIVAS</span><span class="ind-val">${d.active_cryptos.toLocaleString('pt-BR')}</span></div>
    <div class="ind-row"><span class="ind-name">DOM. BTC</span><span class="ind-val neu">${d.btc_dominance.toFixed(1)}%</span></div>
    <div class="ind-row"><span class="ind-name">DOM. ETH</span><span class="ind-val" style="color:#40a0ff">${d.eth_dominance.toFixed(1)}%</span></div>
  `;
  document.getElementById('ticker-btcd').textContent=`BTC DOM ${d.btc_dominance.toFixed(1)}%`;
  desenharDonut(d.btc_dominance, d.eth_dominance);
}

function desenharDonut(btc, eth) {
  const canvas=document.getElementById('donut-canvas');
  const ctx=canvas.getContext('2d');
  const cx=80, cy=80, r=60, lw=18;
  const outros=100-btc-eth;
  const segs=[
    {val:btc,  color:'#e8a020', label:'BTC'},
    {val:eth,  color:'#40a0ff', label:'ETH'},
    {val:outros, color:'#2a2f38', label:'Outros'},
  ];
  ctx.clearRect(0,0,160,160);
  let start=-Math.PI/2;
  segs.forEach(s=>{
    const angle=(s.val/100)*Math.PI*2;
    ctx.beginPath(); ctx.arc(cx,cy,r,start,start+angle);
    ctx.lineWidth=lw; ctx.strokeStyle=s.color; ctx.stroke();
    start+=angle;
  });
  // Centro
  ctx.font='bold 14px IBM Plex Mono'; ctx.fillStyle='#fff'; ctx.textAlign='center';
  ctx.fillText(`${btc.toFixed(1)}%`,cx,cy-4);
  ctx.font='9px IBM Plex Mono'; ctx.fillStyle='#5a6070';
  ctx.fillText('BTC DOM',cx,cy+12);

  document.getElementById('donut-legend').innerHTML=segs.map(s=>`
    <div class="donut-legend-item">
      <div class="donut-dot" style="background:${s.color}"></div>
      <span>${s.label} ${s.val.toFixed(1)}%</span>
    </div>`).join('');
}

// ── Alertas ───────────────────────────────────────────────────────────────────
async function carregarAlertas() {
  const r=await fetch('/api/alertas');
  const data=await r.json(); if(!data.ok) return;
  state.alertas=data.alertas;
  renderAlertas();
}

function renderAlertas() {
  const ativos=state.alertas.filter(a=>!a.disparado);
  const disparados=state.alertas.filter(a=>a.disparado);
  const elA=document.getElementById('alertas-list');
  const elD=document.getElementById('alertas-disparados');

  elA.innerHTML=ativos.length?ativos.map(a=>`
    <div class="alerta-item">
      <div class="alerta-info">
        <div class="alerta-par">${a.par}</div>
        <div class="alerta-cond">${a.condicao==='acima'?'📈 Preço ACIMA de':'📉 Preço ABAIXO de'}</div>
      </div>
      <div class="alerta-preco">$ ${fmt(a.preco)}</div>
      <button class="btn-del" onclick="delAlerta(${a.id})">✕ REMOVER</button>
    </div>`).join('')
    :`<div style="padding:20px;text-align:center;color:var(--text2);font-family:var(--font-mono);font-size:11px">Nenhum alerta ativo</div>`;

  elD.innerHTML=disparados.length?disparados.map(a=>`
    <div class="alerta-item alerta-disparado">
      <div class="alerta-info">
        <div class="alerta-par">${a.par}</div>
        <div class="alerta-cond">${a.condicao==='acima'?'📈 Passou ACIMA de':'📉 Passou ABAIXO de'}</div>
      </div>
      <div class="alerta-preco">$ ${fmt(a.preco)}</div>
    </div>`).join('')
    :`<div style="padding:20px;text-align:center;color:var(--text2);font-family:var(--font-mono);font-size:11px">Nenhum alerta disparado ainda</div>`;
}

async function addAlerta() {
  const par=document.getElementById('al-par').value;
  const cond=document.getElementById('al-cond').value;
  const preco=parseFloat(document.getElementById('al-preco').value);
  if (!preco) return toast('Digite um preço válido','err');
  const r=await fetch('/api/alertas',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({par,condicao:cond,preco})});
  const data=await r.json();
  if (data.ok) { toast('Alerta criado!','ok'); document.getElementById('al-preco').value=''; carregarAlertas(); }
  else toast(data.erro,'err');
}

async function delAlerta(id) {
  await fetch(`/api/alertas/${id}`,{method:'DELETE'});
  carregarAlertas();
}

async function checarAlertas(preco) {
  const r=await fetch('/api/alertas/checar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({par:state.par,preco})});
  const data=await r.json();
  if (data.ok && data.disparados.length) {
    data.disparados.forEach(a=>{
      mostrarAlertaNotif(a);
      tocarSom();
    });
    carregarAlertas();
  }
}

function mostrarAlertaNotif(a) {
  const el=document.createElement('div');
  el.className='alert-notif';
  el.innerHTML=`<div class="alert-notif-title">🔔 ALERTA DISPARADO</div>${a.par} ${a.condicao==='acima'?'passou ACIMA de':'passou ABAIXO de'} $ ${fmt(a.preco)}`;
  document.body.appendChild(el);
  setTimeout(()=>el.classList.add('show'),50);
  setTimeout(()=>{ el.classList.remove('show'); setTimeout(()=>el.remove(),400); },6000);
}

function tocarSom() {
  try {
    const ctx=new AudioContext();
    const osc=ctx.createOscillator();
    const gain=ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.setValueAtTime(880,ctx.currentTime);
    osc.frequency.setValueAtTime(660,ctx.currentTime+0.1);
    gain.gain.setValueAtTime(0.3,ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001,ctx.currentTime+0.4);
    osc.start(ctx.currentTime); osc.stop(ctx.currentTime+0.4);
  } catch(e){}
}

// ── Trades ────────────────────────────────────────────────────────────────────
async function carregarTrades() {
  const r=await fetch('/api/trades');
  const data=await r.json(); if(!data.ok) return;
  state.tradesData=data.trades;
  renderTrades(data.trades);
  renderTradesMetrics(data.resumo);
  renderHistChart(data.historico||[]);
}

function renderTrades(trades) {
  const tbody=document.getElementById('trades-tbody');
  if (!trades.length) {
    tbody.innerHTML='<tr><td colspan="9" style="text-align:center;color:var(--text2);padding:24px;font-family:var(--font-mono);font-size:11px">Nenhum trade registrado</td></tr>';
    return;
  }
  tbody.innerHTML=trades.map(t=>{
    const cls=t.lado==='BUY'?'pos':'neg', em=t.lado==='BUY'?'🟢':'🔴';
    return `<tr><td>${t.data||''}</td><td>${t.hora||''}</td><td>${t.par||''}</td><td class="${cls}">${em} ${t.lado||''}</td><td>${t.tipo||''}</td><td>${Number(t.quantidade||0).toFixed(6)}</td><td>$ ${fmt(t.preco||0)}</td><td>$ ${fmt(t.valor_usdt||0)}</td><td style="color:var(--text2)">${t.nota||''}</td></tr>`;
  }).join('');
}

function renderTradesMetrics(r) {
  if (!r||!r.total_trades) return;
  document.getElementById('trades-metrics').innerHTML=`
    <div class="metric-box"><div class="metric-label">TOTAL TRADES</div><div class="metric-val">${r.total_trades}</div></div>
    <div class="metric-box"><div class="metric-label">COMPRAS</div><div class="metric-val pos">${r.compras}</div></div>
    <div class="metric-box"><div class="metric-label">VENDAS</div><div class="metric-val neg">${r.vendas}</div></div>
    <div class="metric-box"><div class="metric-label">VOLUME TOTAL</div><div class="metric-val">$ ${fmt(r.volume_total)}</div></div>
  `;
}

function renderHistChart(historico) {
  const container=document.getElementById('hist-chart');
  if (!historico.length) {
    container.innerHTML='<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text2);font-family:var(--font-mono);font-size:11px">Sem dados de histórico</div>';
    return;
  }
  if (!chartHist) {
    chartHist=LightweightCharts.createChart(container,{
      ...CHART_OPTS(180),
      layout:{background:{color:'#0d0f12'},textColor:'#5a6070'},
    });
    chartHist.addHistogramSeries({color:'#e8a020',priceLineVisible:false}).setData(
      historico.map(h=>({
        time: h.data.split('/').reverse().join('-'),
        value: h.valor_usdt,
        color: '#e8a020',
      }))
    );
    new ResizeObserver(()=>chartHist.resize(container.clientWidth,180)).observe(container);
  }
}

async function addTradeManual() {
  const body={par:document.getElementById('m-par').value,lado:document.getElementById('m-lado').value,tipo:'Manual',quantidade:document.getElementById('m-qtd').value,preco:document.getElementById('m-preco').value,nota:document.getElementById('m-nota').value};
  const r=await fetch('/api/trades',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await r.json();
  if(data.ok){toast('Trade registrado!','ok');carregarTrades();}else toast(data.erro,'err');
}

function filtrarTrades() {
  let t=[...state.tradesData];
  const fp=document.getElementById('f-par').value, fl=document.getElementById('f-lado').value;
  if(fp) t=t.filter(x=>x.par===fp);
  if(fl) t=t.filter(x=>x.lado===fl);
  renderTrades(t);
}

function exportarCSV() {
  if (!state.tradesData.length) return toast('Sem trades para exportar','err');
  const cols=Object.keys(state.tradesData[0]);
  const csv=[cols.join(','),...state.tradesData.map(r=>cols.map(c=>r[c]??'').join(','))].join('\n');
  const a=document.createElement('a');
  a.href='data:text/csv;charset=utf-8,'+encodeURIComponent(csv);
  a.download=`bugcrypto_${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
}

// ── Ordens ────────────────────────────────────────────────────────────────────
async function executarOrdem(lado) {
  if(!state.autenticado) return;
  const vu=parseFloat(document.getElementById('buy-usdt').value)||0;
  const qv=parseFloat(document.getElementById('sell-qtd').value)||0;
  const bl=parseFloat(document.getElementById('buy-lim').value)||state.preco;
  const sl2=parseFloat(document.getElementById('sell-lim').value)||state.preco;
  const body={par:state.par,lado,tipo:state.tipoOrdem,valor_usdt:lado==='buy'?vu:qv*state.preco,preco_atual:state.preco,preco_limite:lado==='buy'?bl:sl2};
  const msg=document.getElementById('trade-msg');
  msg.textContent='Executando...'; msg.style.color='var(--text2)';
  const r=await fetch('/api/ordem',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await r.json();
  if(data.sucesso){msg.textContent='✅ Ordem executada!';msg.style.color='var(--pos)';toast('Ordem executada!','ok');carregarTrades();}
  else{msg.textContent='❌ '+data.erro;msg.style.color='var(--neg)';toast(data.erro,'err');}
  setTimeout(()=>msg.textContent='',5000);
}

// ── UI helpers ────────────────────────────────────────────────────────────────
function renderSinal(sig) {
  const el=document.getElementById('signal-value'), panel=document.getElementById('signal-panel');
  el.textContent=sig.decisao;
  document.getElementById('signal-score').textContent=`Score: ${sig.score>0?'+':''}${sig.score} / 4 indicadores`;
  document.getElementById('signal-details').innerHTML=sig.details.map(d=>`<div class="signal-det-row ${d.cls}">${d.txt}</div>`).join('');
  el.className='signal-value';
  if(sig.decisao==='BOM PARA COMPRAR'){el.classList.add('pos');panel.style.borderColor='#22c97a';panel.style.boxShadow='0 0 20px rgba(34,201,122,0.08)';}
  else if(sig.decisao==='NÃO COMPRAR'){el.classList.add('neg');panel.style.borderColor='#e84040';panel.style.boxShadow='0 0 20px rgba(232,64,64,0.08)';}
  else{el.classList.add('neu');panel.style.borderColor='#e8a020';panel.style.boxShadow='0 0 20px rgba(232,160,32,0.06)';}
}

function setMetric(id,txt,cls=''){const el=document.getElementById(id);el.textContent=txt;el.className='metric-val '+cls;}
function setInd(id,txt,cls=''){const el=document.getElementById(id);el.textContent=txt;el.className='ind-val '+cls;}
function fmt(n){return (parseFloat(n)||0).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});}
function atualizarEst(){
  const p=state.preco, vc=parseFloat(document.getElementById('buy-usdt').value)||0, qv=parseFloat(document.getElementById('sell-qtd').value)||0, m=state.par.split('/')[0];
  document.getElementById('buy-est').textContent=`≈ ${(vc/(p||1)).toFixed(6)} ${m}`;
  document.getElementById('sell-est').textContent=`≈ $ ${fmt(qv*p)}`;
}

function setTipoOrdem(tipo,btn){
  state.tipoOrdem=tipo;
  document.querySelectorAll('.trade-type-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('buy-lim-f').style.display=tipo==='limite'?'block':'none';
  document.getElementById('sell-lim-f').style.display=tipo==='limite'?'block':'none';
  if(tipo==='limite'){document.getElementById('buy-lim').value=(state.preco*0.99).toFixed(2);document.getElementById('sell-lim').value=(state.preco*1.01).toFixed(2);}
}

function switchTab(tab,btn){
  document.querySelectorAll('.tab-content').forEach(el=>el.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(el=>el.classList.remove('active'));
  document.getElementById('tab-'+tab).classList.add('active');
  if(btn) btn.classList.add('active');
  if(tab==='trades') carregarTrades();
  if(tab==='alertas') carregarAlertas();
  if(tab==='mercado'){carregarCoinGecko();carregarGlobal();}
}

let _toastTimer;
function toast(msg,type='ok'){
  const el=document.getElementById('toast');
  el.textContent=msg; el.className=`toast ${type} show`;
  clearTimeout(_toastTimer); _toastTimer=setTimeout(()=>el.classList.remove('show'),3500);
}

async function refreshAll(){
  const ic=document.getElementById('refresh-icon');
  ic.style.transform='rotate(360deg)'; ic.style.transition='transform 0.5s';
  setTimeout(()=>{ic.style.transform='';ic.style.transition='';},500);
  await Promise.all([carregarPreco(),carregarCandles(),carregarOrderbook()]);
}

// ── Event listeners ───────────────────────────────────────────────────────────
document.getElementById('par-select').addEventListener('change',e=>{state.par=e.target.value;refreshAll();});
document.querySelectorAll('.tf-btn').forEach(btn=>btn.addEventListener('click',()=>{
  document.querySelectorAll('.tf-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active'); state.tf=btn.dataset.tf; carregarCandles();
}));
document.getElementById('candles-range').addEventListener('input',e=>{state.lim=parseInt(e.target.value);document.getElementById('candles-val').textContent=state.lim;});
document.getElementById('candles-range').addEventListener('change',()=>carregarCandles());
document.getElementById('auth-toggle').addEventListener('change',e=>{
  state.autenticado=e.target.checked;
  document.getElementById('btn-buy').disabled=!state.autenticado;
  document.getElementById('btn-sell').disabled=!state.autenticado;
  toast(state.autenticado?'Modo autenticado ativado':'Modo autenticado desativado','ok');
});

// ── Init ──────────────────────────────────────────────────────────────────────
initCharts();
refreshAll();
setInterval(refreshAll,15000);
setInterval(()=>document.getElementById('clock').textContent=new Date().toLocaleTimeString('pt-BR'),1000);
document.getElementById('clock').textContent=new Date().toLocaleTimeString('pt-BR');
