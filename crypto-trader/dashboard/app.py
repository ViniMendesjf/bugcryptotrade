import streamlit as st
import pandas as pd
import numpy as np
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import requests
import sys
import os
from datetime import datetime

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from conexao.cliente import buscar_preco, buscar_candles, buscar_orderbook, buscar_saldo
from trading.ordens import (
    executar_ordem_mercado, executar_ordem_limite,
    listar_ordens_abertas, cancelar_ordem, calcular_quantidade_por_usdt
)
from trading.historico import registrar_trade, carregar_trades, calcular_resumo, deletar_trade

# ─── Mapeamentos ──────────────────────────────────────────────────────────────
COINGECKO_IDS = {
    'BTC/USDT': 'bitcoin', 'ETH/USDT': 'ethereum', 'BNB/USDT': 'binancecoin',
    'SOL/USDT': 'solana', 'XRP/USDT': 'ripple', 'ADA/USDT': 'cardano',
    'DOGE/USDT': 'dogecoin', 'DOT/USDT': 'polkadot',
}
TRADINGVIEW_SYMBOLS = {
    'BTC/USDT': 'CRYPTOCOM:BTCUSD', 'ETH/USDT': 'CRYPTOCOM:ETHUSD',
    'BNB/USDT': 'BINANCE:BNBUSDT', 'SOL/USDT': 'CRYPTOCOM:SOLUSD',
    'XRP/USDT': 'CRYPTOCOM:XRPUSD', 'ADA/USDT': 'CRYPTOCOM:ADAUSD',
    'DOGE/USDT': 'CRYPTOCOM:DOGEUSD', 'DOT/USDT': 'CRYPTOCOM:DOTUSD',
}

# ─── Config ───────────────────────────────────────────────────────────────────
st.set_page_config(page_title="BUGCRYPTO TRADE", page_icon="🐛", layout="wide", initial_sidebar_state="expanded")

st.markdown("""
<style>
@import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;600;800&display=swap');
html, body, [class*="css"] { font-family: 'Syne', sans-serif; }
.stApp { background: #0a0a0f; color: #e0e0e0; }
.metric-card {
    background: linear-gradient(135deg, #12121a 0%, #1a1a2e 100%);
    border: 1px solid #2a2a4a; border-radius: 12px; padding: 14px 18px; margin: 4px 0;
}
.metric-label { font-size: 10px; color: #888; letter-spacing: 2px; text-transform: uppercase; font-family: 'Space Mono', monospace; }
.metric-value { font-size: 22px; font-weight: 800; color: #fff; font-family: 'Space Mono', monospace; }
.metric-pos { color: #00e676; }
.metric-neg { color: #ff5252; }
.signal-box { border-radius: 16px; padding: 18px 24px; text-align: center; margin: 8px 0; border: 2px solid; }
.signal-buy { background: rgba(0,230,118,0.1); border-color: #00e676; }
.signal-sell { background: rgba(255,82,82,0.1); border-color: #ff5252; }
.signal-neutral { background: rgba(255,214,0,0.1); border-color: #ffd600; }
.signal-title { font-size: 28px; font-weight: 800; font-family: 'Syne', sans-serif; }
.signal-sub { font-size: 11px; color: #aaa; font-family: 'Space Mono', monospace; letter-spacing: 1px; margin-top: 4px; }
.ind-card { background: #12121a; border: 1px solid #2a2a4a; border-radius: 10px; padding: 10px 16px; margin: 3px 0; display: flex; justify-content: space-between; align-items: center; }
.ind-name { font-size: 11px; color: #888; font-family: 'Space Mono', monospace; }
.ind-val { font-size: 13px; font-weight: 700; font-family: 'Space Mono', monospace; }
.section-title { font-size: 11px; letter-spacing: 3px; text-transform: uppercase; color: #555; font-family: 'Space Mono', monospace; margin: 14px 0 6px; }
h1, h2, h3 { color: #fff; font-family: 'Syne', sans-serif; }
</style>
""", unsafe_allow_html=True)

# ─── Indicadores técnicos ─────────────────────────────────────────────────────
def calcular_rsi(series, periodo=14):
    delta = series.diff()
    ganho = delta.clip(lower=0).rolling(periodo).mean()
    perda = (-delta.clip(upper=0)).rolling(periodo).mean()
    rs = ganho / perda
    return 100 - (100 / (1 + rs))

def calcular_macd(series, rapido=12, lento=26, sinal=9):
    ema_r = series.ewm(span=rapido, adjust=False).mean()
    ema_l = series.ewm(span=lento, adjust=False).mean()
    macd = ema_r - ema_l
    signal = macd.ewm(span=sinal, adjust=False).mean()
    return macd, signal, macd - signal

def calcular_bollinger(series, periodo=20, desvios=2):
    ma = series.rolling(periodo).mean()
    std = series.rolling(periodo).std()
    return ma + desvios * std, ma, ma - desvios * std

def gerar_sinal(df):
    sinais, detalhes = [], []
    rsi = df['rsi'].iloc[-1]
    if rsi < 35:   sinais.append(1);  detalhes.append(f"RSI {rsi:.1f} — sobrevendido 🟢")
    elif rsi > 65: sinais.append(-1); detalhes.append(f"RSI {rsi:.1f} — sobrecomprado 🔴")
    else:          sinais.append(0);  detalhes.append(f"RSI {rsi:.1f} — neutro 🟡")

    mv, sv = df['macd'].iloc[-1], df['macd_signal'].iloc[-1]
    mp, sp = df['macd'].iloc[-2], df['macd_signal'].iloc[-2]
    if mv > sv and mp <= sp:   sinais.append(1);  detalhes.append("MACD cruzou para cima 🟢")
    elif mv < sv and mp >= sp: sinais.append(-1); detalhes.append("MACD cruzou para baixo 🔴")
    else:
        sinais.append(0)
        detalhes.append(f"MACD {'acima' if mv > sv else 'abaixo'} do sinal 🟡")

    p = df['close'].iloc[-1]
    bu, bm, bd = df['bb_up'].iloc[-1], df['bb_mid'].iloc[-1], df['bb_dn'].iloc[-1]
    if p < bd:   sinais.append(1);  detalhes.append("Preço abaixo da Banda inferior 🟢")
    elif p > bu: sinais.append(-1); detalhes.append("Preço acima da Banda superior 🔴")
    else:        sinais.append(0);  detalhes.append("Preço dentro das Bandas 🟡")

    ma20, ma50 = df['ma20'].iloc[-1], df['ma50'].iloc[-1]
    if p > ma20 > ma50:   sinais.append(1);  detalhes.append("Preço acima MA20 e MA50 🟢")
    elif p < ma20 < ma50: sinais.append(-1); detalhes.append("Preço abaixo MA20 e MA50 🔴")
    else:                 sinais.append(0);  detalhes.append("MAs sem tendência clara 🟡")

    score = sum(sinais)
    decisao = "BOM PARA COMPRAR" if score >= 2 else ("NÃO COMPRAR" if score <= -2 else "NEUTRO")
    return decisao, score, detalhes, rsi, mv, p, bu, bm, bd, ma20, ma50

# ─── CoinGecko ────────────────────────────────────────────────────────────────
@st.cache_data(ttl=120)
def get_coingecko(coin_id):
    try:
        r = requests.get(f"https://api.coingecko.com/api/v3/coins/{coin_id}?localization=false&tickers=false&community_data=true&developer_data=false", timeout=8)
        if r.status_code == 200:
            d = r.json(); md = d.get('market_data', {})
            return {
                'market_cap_rank': d.get('market_cap_rank', '?'),
                'sentiment_up': d.get('sentiment_votes_up_percentage', 0),
                'market_cap': md.get('market_cap', {}).get('usd', 0),
                'ath_change': md.get('ath_change_percentage', {}).get('usd', 0),
            }
    except: pass
    return None

@st.cache_data(ttl=300)
def get_global_market():
    try:
        r = requests.get("https://api.coingecko.com/api/v3/global", timeout=8)
        if r.status_code == 200:
            d = r.json().get('data', {})
            return {
                'btc_dominance': d.get('market_cap_percentage', {}).get('btc', 0),
                'market_cap_change': d.get('market_cap_change_percentage_24h_usd', 0),
            }
    except: pass
    return None

@st.cache_data(ttl=10)
def get_preco(simbolo): return buscar_preco(simbolo)

@st.cache_data(ttl=30)
def get_candles(simbolo, tf, lim): return buscar_candles(simbolo, tf, lim)

@st.cache_data(ttl=5)
def get_orderbook(simbolo): return buscar_orderbook(simbolo, limite=15)

# ─── Sidebar ──────────────────────────────────────────────────────────────────
with st.sidebar:
    st.markdown("## 🐛 BUGCRYPTO TRADE")
    st.markdown("---")
    NOMES_MOEDAS = {
    'BTC/USDT': '₿ Bitcoin',
    'ETH/USDT': 'Ξ Ethereum',
    'BNB/USDT': '⬡ BNB',
    'SOL/USDT': '◎ Solana',
    'XRP/USDT': '✕ XRP',
    'ADA/USDT': '₳ Cardano',
    'DOGE/USDT': 'Ð Dogecoin',
    'DOT/USDT': '● Polkadot',
}
    nome_selecionado = st.selectbox("Par de Negociação", list(NOMES_MOEDAS.values()))
    par = list(NOMES_MOEDAS.keys())[list(NOMES_MOEDAS.values()).index(nome_selecionado)]
    timeframe = st.selectbox("Timeframe", ["1m", "5m", "15m", "1h", "4h", "1d"], index=3)
    limite_candles = st.slider("Candles", 60, 500, 200)
    st.markdown("---")
    aba_grafico = st.radio("Gráfico", ["📊 Plotly + Indicadores", "📺 TradingView"])
    st.markdown("---")
    modo_autenticado = st.toggle("🔐 Modo Autenticado", value=False)
    if st.button("🔄 Atualizar", use_container_width=True): st.cache_data.clear()

# ─── Cabeçalho ────────────────────────────────────────────────────────────────
col_title, col_time = st.columns([3, 1])
with col_title:
    st.markdown(f"# 🐛 {par.replace('/', ' / ')}")
with col_time:
    st.markdown(f"<div style='text-align:right;color:#555;font-family:Space Mono;font-size:12px;padding-top:20px'>{datetime.now().strftime('%d/%m/%Y %H:%M:%S')}</div>", unsafe_allow_html=True)

# ─── Métricas de preço ────────────────────────────────────────────────────────
try:
    dados = get_preco(par)
    variacao = dados['variacao_24h'] or 0
    preco_atual = dados['preco_atual']
    cor_var = "metric-pos" if variacao >= 0 else "metric-neg"
    sv = "+" if variacao >= 0 else ""
    c1,c2,c3,c4,c5 = st.columns(5)
    with c1: st.markdown(f'<div class="metric-card"><div class="metric-label">Preço Atual</div><div class="metric-value">$ {preco_atual:,.2f}</div></div>', unsafe_allow_html=True)
    with c2: st.markdown(f'<div class="metric-card"><div class="metric-label">Variação 24h</div><div class="metric-value {cor_var}">{sv}{variacao:.2f}%</div></div>', unsafe_allow_html=True)
    with c3: st.markdown(f'<div class="metric-card"><div class="metric-label">Máximo 24h</div><div class="metric-value metric-pos">$ {dados["maior_24h"]:,.2f}</div></div>', unsafe_allow_html=True)
    with c4: st.markdown(f'<div class="metric-card"><div class="metric-label">Mínimo 24h</div><div class="metric-value metric-neg">$ {dados["menor_24h"]:,.2f}</div></div>', unsafe_allow_html=True)
    with c5:
        vol = dados['volume_24h'] or 0
        vf = f"$ {vol/1e6:.1f}M" if vol > 1e6 else f"$ {vol:,.0f}"
        st.markdown(f'<div class="metric-card"><div class="metric-label">Volume 24h</div><div class="metric-value">{vf}</div></div>', unsafe_allow_html=True)
except Exception as e:
    st.error(f"Erro ao buscar preço: {e}"); st.stop()

st.markdown("")

# ─── Abas principais ──────────────────────────────────────────────────────────
aba_dash, aba_trades = st.tabs(["📊 Dashboard", "📋 Histórico de Trades"])

with aba_trades:
    st.markdown("### 📋 Histórico de Trades")
    df_trades = carregar_trades()
    resumo = calcular_resumo(df_trades)

    if resumo:
        r1, r2, r3, r4 = st.columns(4)
        with r1: st.markdown(f'<div class="metric-card"><div class="metric-label">Total de Trades</div><div class="metric-value" style="font-size:20px">{resumo["total_trades"]}</div></div>', unsafe_allow_html=True)
        with r2: st.markdown(f'<div class="metric-card"><div class="metric-label">Compras</div><div class="metric-value metric-pos" style="font-size:20px">{resumo["compras"]}</div></div>', unsafe_allow_html=True)
        with r3: st.markdown(f'<div class="metric-card"><div class="metric-label">Vendas</div><div class="metric-value metric-neg" style="font-size:20px">{resumo["vendas"]}</div></div>', unsafe_allow_html=True)
        with r4: st.markdown(f'<div class="metric-card"><div class="metric-label">Volume Total</div><div class="metric-value" style="font-size:20px">$ {resumo["volume_total"]:,.2f}</div></div>', unsafe_allow_html=True)
        st.markdown("")

    col_f1, col_f2, col_f3 = st.columns(3)
    with col_f1:
        filtro_par = st.selectbox("Filtrar por par", ["Todos"] + list(COINGECKO_IDS.keys()), key="filtro_par")
    with col_f2:
        filtro_lado = st.selectbox("Filtrar por lado", ["Todos", "BUY", "SELL"], key="filtro_lado")
    with col_f3:
        filtro_tipo = st.selectbox("Filtrar por tipo", ["Todos", "Mercado", "Limite", "Manual"], key="filtro_tipo")

    df_view = df_trades.copy()
    if filtro_par != "Todos" and not df_view.empty:
        df_view = df_view[df_view['par'] == filtro_par]
    if filtro_lado != "Todos" and not df_view.empty:
        df_view = df_view[df_view['lado'] == filtro_lado]
    if filtro_tipo != "Todos" and not df_view.empty:
        df_view = df_view[df_view['tipo'] == filtro_tipo]

    if df_view.empty:
        st.info("Nenhum trade registrado ainda. Execute uma ordem ou adicione manualmente abaixo.")
    else:
        df_display = df_view.copy()
        df_display['lado'] = df_display['lado'].apply(lambda x: f"🟢 {x}" if x == 'BUY' else f"🔴 {x}")
        df_display['preco'] = df_display['preco'].apply(lambda x: f"$ {float(x):,.2f}" if pd.notna(x) and x != '' else '')
        df_display['valor_usdt'] = df_display['valor_usdt'].apply(lambda x: f"$ {float(x):,.2f}" if pd.notna(x) and x != '' else '')
        df_display.columns = ['Data','Hora','Par','Lado','Tipo','Qtd','Preço','Valor USDT','Resultado','Nota']
        st.dataframe(df_display, use_container_width=True, hide_index=True)
        csv = df_view.to_csv(index=False).encode('utf-8')
        st.download_button("⬇️ Exportar CSV", data=csv, file_name=f"trades_{datetime.now().strftime('%Y%m%d')}.csv", mime='text/csv')

    st.markdown("---")

    if not df_trades.empty and resumo.get('pares'):
        col_g1, col_g2 = st.columns(2)
        with col_g1:
            st.markdown("**Trades por par**")
            fig_p = go.Figure(go.Pie(
                labels=list(resumo['pares'].keys()),
                values=list(resumo['pares'].values()),
                hole=0.5,
                marker=dict(colors=['#00e676','#40c4ff','#ffd740','#ff9100','#e040fb','#ff5252','#64ffda','#82b1ff'])
            ))
            fig_p.update_layout(height=260, paper_bgcolor='#0a0a0f', font=dict(color='#888', family='Space Mono'), margin=dict(l=10,r=10,t=10,b=10), showlegend=True, legend=dict(font=dict(size=10)))
            st.plotly_chart(fig_p, use_container_width=True)
        with col_g2:
            st.markdown("**Compras vs Vendas**")
            fig_cv = go.Figure(go.Bar(
                x=['COMPRAS', 'VENDAS'],
                y=[resumo['compras'], resumo['vendas']],
                marker_color=['#00e676', '#ff5252'],
            ))
            fig_cv.update_layout(height=260, paper_bgcolor='#0a0a0f', plot_bgcolor='#0d0d16', font=dict(color='#888', family='Space Mono'), margin=dict(l=10,r=10,t=10,b=10))
            fig_cv.update_xaxes(gridcolor='#1a1a2e')
            fig_cv.update_yaxes(gridcolor='#1a1a2e')
            st.plotly_chart(fig_cv, use_container_width=True)

    st.markdown("---")

    with st.expander("➕ Adicionar trade manualmente"):
        m1, m2, m3 = st.columns(3)
        with m1:
            m_par = st.selectbox("Par", list(COINGECKO_IDS.keys()), key="m_par")
            m_lado = st.radio("Lado", ["BUY", "SELL"], horizontal=True, key="m_lado")
        with m2:
            m_qtd = st.number_input("Quantidade", min_value=0.0, value=0.001, format="%.6f", key="m_qtd")
            m_preco = st.number_input("Preço (USDT)", min_value=0.0, value=float(preco_atual), format="%.2f", key="m_preco")
        with m3:
            m_tipo = st.selectbox("Tipo", ["Manual", "Mercado", "Limite"], key="m_tipo")
            m_nota = st.text_input("Nota (opcional)", key="m_nota")
        if st.button("💾 Registrar Trade", use_container_width=True):
            registrar_trade(m_par, m_lado, m_tipo, m_qtd, m_preco, m_nota)
            st.success("✅ Trade registrado!")
            st.rerun()

with aba_dash:
    col_main, col_side = st.columns([2.6, 1])

    with col_main:
        if aba_grafico == "📺 TradingView":
            tv_sym = TRADINGVIEW_SYMBOLS.get(par, 'BINANCE:BTCUSDT')
            tv_tf = {'1m':'1','5m':'5','15m':'15','1h':'60','4h':'240','1d':'D'}.get(timeframe, '60')
            st.components.v1.html(f"""
            <div class="tradingview-widget-container" style="height:500px">
              <div id="tv_chart"></div>
              <script type="text/javascript" src="https://s3.tradingview.com/tv.js"></script>
              <script>
              new TradingView.widget({{
                "width":"100%","height":500,"symbol":"{tv_sym}","interval":"{tv_tf}",
                "timezone":"America/Sao_Paulo","theme":"dark","style":"1","locale":"br",
                "toolbar_bg":"#0d0d16","enable_publishing":false,"hide_side_toolbar":false,
                "allow_symbol_change":false,
                "studies":["RSI@tv-basicstudies","MACD@tv-basicstudies","BB@tv-basicstudies"],
                "container_id":"tv_chart"
              }});
              </script>
            </div>""", height=510)
        else:
            try:
                raw = get_candles(par, timeframe, limite_candles)
                df = pd.DataFrame(raw, columns=['timestamp','open','high','low','close','volume'])
                df['datetime'] = pd.to_datetime(df['timestamp'], unit='ms')
                df['ma20'] = df['close'].rolling(20).mean()
                df['ma50'] = df['close'].rolling(50).mean()
                df['rsi'] = calcular_rsi(df['close'])
                df['macd'], df['macd_signal'], df['macd_hist'] = calcular_macd(df['close'])
                df['bb_up'], df['bb_mid'], df['bb_dn'] = calcular_bollinger(df['close'])

                fig = make_subplots(rows=3, cols=1, shared_xaxes=True, row_heights=[0.6,0.2,0.2], vertical_spacing=0.02)
                fig.add_trace(go.Candlestick(x=df['datetime'], open=df['open'], high=df['high'], low=df['low'], close=df['close'], name=par, increasing_line_color='#00e676', decreasing_line_color='#ff5252', increasing_fillcolor='#00e676', decreasing_fillcolor='#ff5252'), row=1, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['bb_up'], line=dict(color='rgba(100,100,255,0.4)',width=1,dash='dot'), name='BB+', showlegend=False), row=1, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['bb_dn'], line=dict(color='rgba(100,100,255,0.4)',width=1,dash='dot'), fill='tonexty', fillcolor='rgba(100,100,255,0.04)', name='BB-', showlegend=False), row=1, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['ma20'], line=dict(color='#ffd740',width=1.5), name='MA 20'), row=1, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['ma50'], line=dict(color='#40c4ff',width=1.5), name='MA 50'), row=1, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['rsi'], line=dict(color='#e040fb',width=1.5), name='RSI'), row=2, col=1)
                fig.add_hline(y=70, line=dict(color='#ff5252',width=1,dash='dot'), row=2, col=1)
                fig.add_hline(y=30, line=dict(color='#00e676',width=1,dash='dot'), row=2, col=1)
                cores_h = ['#00e676' if v >= 0 else '#ff5252' for v in df['macd_hist']]
                fig.add_trace(go.Bar(x=df['datetime'], y=df['macd_hist'], marker_color=cores_h, name='Histograma', opacity=0.7), row=3, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['macd'], line=dict(color='#40c4ff',width=1.5), name='MACD'), row=3, col=1)
                fig.add_trace(go.Scatter(x=df['datetime'], y=df['macd_signal'], line=dict(color='#ff9100',width=1.5), name='Sinal MACD'), row=3, col=1)
                fig.update_layout(height=530, paper_bgcolor='#0a0a0f', plot_bgcolor='#0d0d16', font=dict(family='Space Mono',color='#888'), xaxis_rangeslider_visible=False, legend=dict(orientation='h',y=1.02,font=dict(size=10)), margin=dict(l=10,r=10,t=10,b=10))
                for ax in ['xaxis','xaxis2','xaxis3']: fig.update_layout(**{ax: dict(gridcolor='#1a1a2e')})
                for ax in ['yaxis','yaxis2','yaxis3']: fig.update_layout(**{ax: dict(gridcolor='#1a1a2e',side='right')})
                st.plotly_chart(fig, use_container_width=True)
            except Exception as e:
                st.error(f"Erro no gráfico: {e}")

        st.markdown('<div class="section-title">📡 Dados de Mercado — CoinGecko</div>', unsafe_allow_html=True)
        cg = get_coingecko(COINGECKO_IDS.get(par))
        gm = get_global_market()
        cg1,cg2,cg3,cg4 = st.columns(4)
        if cg:
            mc = cg['market_cap']
            mc_fmt = f"$ {mc/1e9:.1f}B" if mc > 1e9 else f"$ {mc/1e6:.1f}M"
            with cg1: st.markdown(f'<div class="metric-card"><div class="metric-label">Market Cap</div><div class="metric-value" style="font-size:16px">{mc_fmt}</div></div>', unsafe_allow_html=True)
            with cg2: st.markdown(f'<div class="metric-card"><div class="metric-label">Ranking</div><div class="metric-value" style="font-size:16px">#{cg["market_cap_rank"]}</div></div>', unsafe_allow_html=True)
            with cg3: st.markdown(f'<div class="metric-card"><div class="metric-label">Sentimento ▲</div><div class="metric-value metric-pos" style="font-size:16px">{cg["sentiment_up"]:.0f}%</div></div>', unsafe_allow_html=True)
            with cg4:
                ac = cg['ath_change']; cor_a = "metric-pos" if ac >= 0 else "metric-neg"
                st.markdown(f'<div class="metric-card"><div class="metric-label">Dist. ATH</div><div class="metric-value {cor_a}" style="font-size:16px">{ac:.1f}%</div></div>', unsafe_allow_html=True)
        else:
            st.info("CoinGecko indisponível (limite de requisições). Aguarde 1 minuto e atualize.")
        if gm:
            cg5,cg6,_ = st.columns(3)
            with cg5: st.markdown(f'<div class="metric-card"><div class="metric-label">BTC Dominância</div><div class="metric-value" style="font-size:16px">{gm["btc_dominance"]:.1f}%</div></div>', unsafe_allow_html=True)
            with cg6:
                mc_ch = gm['market_cap_change']; cor_m = "metric-pos" if mc_ch >= 0 else "metric-neg"
                sm = "+" if mc_ch >= 0 else ""
                st.markdown(f'<div class="metric-card"><div class="metric-label">Mercado Global 24h</div><div class="metric-value {cor_m}" style="font-size:16px">{sm}{mc_ch:.2f}%</div></div>', unsafe_allow_html=True)

    with col_side:
        st.markdown('<div class="section-title">🚦 Sinal de Operação</div>', unsafe_allow_html=True)
        try:
            raw2 = get_candles(par, timeframe, limite_candles)
            df2 = pd.DataFrame(raw2, columns=['timestamp','open','high','low','close','volume'])
            df2['datetime'] = pd.to_datetime(df2['timestamp'], unit='ms')
            df2['ma20'] = df2['close'].rolling(20).mean()
            df2['ma50'] = df2['close'].rolling(50).mean()
            df2['rsi'] = calcular_rsi(df2['close'])
            df2['macd'], df2['macd_signal'], df2['macd_hist'] = calcular_macd(df2['close'])
            df2['bb_up'], df2['bb_mid'], df2['bb_dn'] = calcular_bollinger(df2['close'])

            decisao, score, detalhes, rsi_v, macd_v, p_v, bu_v, bm_v, bd_v, ma20_v, ma50_v = gerar_sinal(df2)

            if decisao == "BOM PARA COMPRAR":  emoji,css,cor = "🟢","signal-buy","#00e676"
            elif decisao == "NÃO COMPRAR":     emoji,css,cor = "🔴","signal-sell","#ff5252"
            else:                               emoji,css,cor = "🟡","signal-neutral","#ffd600"

            st.markdown(f'<div class="signal-box {css}"><div class="signal-title" style="color:{cor}">{emoji} {decisao}</div><div class="signal-sub">Score: {score:+d} / 4 indicadores</div></div>', unsafe_allow_html=True)

            with st.expander("Ver análise detalhada"):
                for d in detalhes:
                    st.markdown(f"<div style='font-size:11px;font-family:Space Mono;padding:3px 0'>{d}</div>", unsafe_allow_html=True)
                if cg:
                    s = cg['sentiment_up']
                    txt = "🟢 Comunidade otimista" if s > 60 else ("🔴 Comunidade pessimista" if s < 40 else "🟡 Sentimento misto")
                    st.markdown(f"<div style='font-size:11px;font-family:Space Mono;padding:3px 0'>{txt} ({s:.0f}% positivo)</div>", unsafe_allow_html=True)

            st.markdown('<div class="section-title">📐 Indicadores</div>', unsafe_allow_html=True)
            rsi_cor = "#ff5252" if rsi_v > 65 else ("#00e676" if rsi_v < 35 else "#ffd600")
            st.markdown(f'<div class="ind-card"><span class="ind-name">RSI (14)</span><span class="ind-val" style="color:{rsi_cor}">{rsi_v:.1f}</span></div>', unsafe_allow_html=True)
            mc_cor = "#00e676" if macd_v > 0 else "#ff5252"
            st.markdown(f'<div class="ind-card"><span class="ind-name">MACD</span><span class="ind-val" style="color:{mc_cor}">{macd_v:.4f}</span></div>', unsafe_allow_html=True)
            ma20c = "#00e676" if p_v > ma20_v else "#ff5252"
            st.markdown(f'<div class="ind-card"><span class="ind-name">MA 20</span><span class="ind-val" style="color:{ma20c}">{ma20_v:,.2f}</span></div>', unsafe_allow_html=True)
            st.markdown(f'<div class="ind-card"><span class="ind-name">MA 50</span><span class="ind-val">{ma50_v:,.2f}</span></div>', unsafe_allow_html=True)
            st.markdown(f'<div class="ind-card"><span class="ind-name">BB Superior</span><span class="ind-val" style="color:#6464ff">{bu_v:,.2f}</span></div>', unsafe_allow_html=True)
            st.markdown(f'<div class="ind-card"><span class="ind-name">BB Inferior</span><span class="ind-val" style="color:#6464ff">{bd_v:,.2f}</span></div>', unsafe_allow_html=True)

        except Exception as e:
            st.warning(f"Indicadores indisponíveis: {e}")

        st.markdown("---")

        st.markdown('<div class="section-title">📖 Order Book</div>', unsafe_allow_html=True)
        try:
            ob = get_orderbook(par)
            ca, cb = st.columns(2)
            with ca:
                st.markdown("<span style='color:#ff5252;font-size:11px;font-family:Space Mono'>VENDA</span>", unsafe_allow_html=True)
                for p,q in reversed(ob['asks'][:8]):
                    st.markdown(f"<div style='font-family:Space Mono;font-size:10px;color:#ff5252'>{p:,.2f}</div>", unsafe_allow_html=True)
            with cb:
                st.markdown("<span style='color:#00e676;font-size:11px;font-family:Space Mono'>COMPRA</span>", unsafe_allow_html=True)
                for p,q in ob['bids'][:8]:
                    st.markdown(f"<div style='font-family:Space Mono;font-size:10px;color:#00e676'>{p:,.2f}</div>", unsafe_allow_html=True)
        except Exception as e:
            st.warning(f"Orderbook indisponível: {e}")

        st.markdown("---")

        st.markdown('<div class="section-title">🔧 Executar Ordem</div>', unsafe_allow_html=True)
        tipo_ordem = st.radio("Tipo", ["Mercado", "Limite"], horizontal=True)
        cb1, cb2 = st.columns(2)
        with cb1:
            st.markdown("**🟢 COMPRAR**")
            val_c = st.number_input("USDT", min_value=1.0, value=50.0, step=10.0, key="buy_usdt")
            qtd_c = calcular_quantidade_por_usdt(preco_atual, val_c) if preco_atual else 0
            st.caption(f"≈ {qtd_c:.6f} {par.split('/')[0]}")
            if tipo_ordem == "Limite":
                preco_c = st.number_input("Preço", value=float(preco_atual*0.99), format="%.2f", key="buy_lim")
            if not modo_autenticado:
                st.button("🟢 COMPRAR", use_container_width=True, disabled=True, key="btn_buy", help="Ative o modo autenticado")
            else:
                if st.button("🟢 COMPRAR", use_container_width=True, key="btn_buy"):
                    with st.spinner("Executando..."):
                        res = executar_ordem_mercado(par,'buy',qtd_c) if tipo_ordem=="Mercado" else executar_ordem_limite(par,'buy',qtd_c,preco_c)
                        if res['sucesso']:
                            registrar_trade(par, 'BUY', tipo_ordem, qtd_c, preco_atual)
                            st.success("✅ Executada e registrada!")
                        else:
                            st.error(f"❌ {res['erro']}")
        with cb2:
            st.markdown("**🔴 VENDER**")
            qtd_v = st.number_input(f"{par.split('/')[0]}", min_value=0.0, value=0.001, format="%.6f", key="sell_qtd")
            st.caption(f"≈ $ {qtd_v*preco_atual:.2f}")
            if tipo_ordem == "Limite":
                preco_v = st.number_input("Preço", value=float(preco_atual*1.01), format="%.2f", key="sell_lim")
            if not modo_autenticado:
                st.button("🔴 VENDER", use_container_width=True, disabled=True, key="btn_sell", help="Ative o modo autenticado")
            else:
                if st.button("🔴 VENDER", use_container_width=True, key="btn_sell"):
                    with st.spinner("Executando..."):
                        res = executar_ordem_mercado(par,'sell',qtd_v) if tipo_ordem=="Mercado" else executar_ordem_limite(par,'sell',qtd_v,preco_v)
                        if res['sucesso']:
                            registrar_trade(par, 'SELL', tipo_ordem, qtd_v, preco_atual)
                            st.success("✅ Executada e registrada!")
                        else:
                            st.error(f"❌ {res['erro']}")

# ─── Carteira / Ordens (autenticado) ──────────────────────────────────────────
if modo_autenticado:
    st.markdown("---")
    cw1, cw2 = st.columns(2)
    with cw1:
        st.markdown("### 💼 Carteira")
        if st.button("Carregar Saldo"):
            try:
                saldo = buscar_saldo()
                if saldo:
                    st.dataframe(pd.DataFrame([{'Moeda':m,'Total':v['total'],'Livre':v['livre'],'Em uso':v['usado']} for m,v in saldo.items()]), use_container_width=True, hide_index=True)
                else:
                    st.info("Carteira vazia ou erro de autenticação.")
            except Exception as e:
                st.error(f"Erro: {e}")
    with cw2:
        st.markdown("### 📋 Ordens Abertas")
        if st.button("Carregar Ordens"):
            try:
                res = listar_ordens_abertas(par)
                if res['sucesso'] and res['ordens']:
                    for o in res['ordens']:
                        co1,co2 = st.columns([3,1])
                        with co1: st.markdown(f"{'🟢' if o['side']=='buy' else '🔴'} **{o['symbol']}** | {o['type']} | {o['amount']} @ {o['price']}")
                        with co2:
                            if st.button("Cancelar", key=f"cancel_{o['id']}"):
                                r = cancelar_ordem(o['symbol'],o['id'])
                                st.success("Cancelada!") if r['sucesso'] else st.error(r['erro'])
                elif res['sucesso']:
                    st.info("Nenhuma ordem aberta.")
                else:
                    st.error(res['erro'])
            except Exception as e:
                st.error(f"Erro: {e}")

# ─── Rodapé ───────────────────────────────────────────────────────────────────
st.markdown("---")
st.markdown("<div style='text-align:center;color:#333;font-family:Space Mono;font-size:10px'>⚠️ BUGCRYPTO TRADE — uso educacional. Não é recomendação financeira. Opere com responsabilidade.</div>", unsafe_allow_html=True)