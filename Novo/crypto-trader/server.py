from flask import Flask, jsonify, render_template, request, redirect, url_for, session
from flask_dance.contrib.google import make_google_blueprint, google
import sys, os, requests as req, json
from dotenv import load_dotenv
load_dotenv()
from functools import wraps

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from conexao.cliente import buscar_preco, buscar_candles, buscar_orderbook, buscar_saldo
from trading.ordens import executar_ordem_mercado, executar_ordem_limite, calcular_quantidade_por_usdt
from trading.historico import registrar_trade, carregar_trades, calcular_resumo

os.environ['OAUTHLIB_INSECURE_TRANSPORT'] = '1'

app = Flask(__name__, template_folder='templates', static_folder='static')
app.secret_key = 'bugcrypto_secret_2026_xk9'

google_bp = make_google_blueprint(
    client_id=os.environ.get('GOOGLE_CLIENT_ID'),
    client_secret=os.environ.get('GOOGLE_CLIENT_SECRET'),
    scope=['openid', 'https://www.googleapis.com/auth/userinfo.email', 'https://www.googleapis.com/auth/userinfo.profile'],
    redirect_url='/auth/callback'
)
app.register_blueprint(google_bp, url_prefix='/auth')

ALERTS_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data', 'alertas.json')
COINGECKO_IDS = {
    'BTC/USDT': 'bitcoin', 'ETH/USDT': 'ethereum', 'BNB/USDT': 'binancecoin',
    'SOL/USDT': 'solana', 'XRP/USDT': 'ripple', 'ADA/USDT': 'cardano',
    'DOGE/USDT': 'dogecoin', 'DOT/USDT': 'polkadot',
}

def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        if not session.get('user'):
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return decorated

def garantir_alertas():
    os.makedirs(os.path.dirname(ALERTS_FILE), exist_ok=True)
    if not os.path.exists(ALERTS_FILE):
        with open(ALERTS_FILE, 'w') as f: json.dump([], f)

def ler_alertas():
    garantir_alertas()
    with open(ALERTS_FILE) as f: return json.load(f)

def salvar_alertas(alertas):
    with open(ALERTS_FILE, 'w') as f: json.dump(alertas, f)

@app.route('/login')
def login():
    if session.get('user'):
        return redirect(url_for('index'))
    return render_template('login.html')

@app.route('/auth/callback')
def auth_callback():
    if not google.authorized:
        return redirect(url_for('google.login'))
    resp = google.get('/oauth2/v2/userinfo')
    if not resp.ok:
        return redirect(url_for('login'))
    info = resp.json()
    session['user'] = {
        'email': info.get('email'),
        'nome': info.get('name'),
        'foto': info.get('picture'),
    }
    return redirect(url_for('index'))

@app.route('/logout')
def logout():
    session.clear()
    return redirect(url_for('login'))

@app.route('/')
@login_required
def index():
    return render_template('index.html', user=session.get('user'))

@app.route('/api/user')
@login_required
def api_user():
    return jsonify({'ok': True, 'user': session.get('user')})

@app.route('/api/preco/<path:simbolo>')
@login_required
def api_preco(simbolo):
    try:
        simbolo = simbolo.replace('-', '/').replace('_', '/')
        return jsonify({'ok': True, 'dados': buscar_preco(simbolo)})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/candles/<path:simbolo>')
@login_required
def api_candles(simbolo):
    try:
        simbolo = simbolo.replace('-', '/').replace('_', '/')
        tf = request.args.get('tf', '1h')
        lim = int(request.args.get('lim', 150))
        return jsonify({'ok': True, 'candles': buscar_candles(simbolo, tf, lim)})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/orderbook/<path:simbolo>')
@login_required
def api_orderbook(simbolo):
    try:
        simbolo = simbolo.replace('-', '/').replace('_', '/')
        ob = buscar_orderbook(simbolo, limite=12)
        return jsonify({'ok': True, 'asks': ob['asks'], 'bids': ob['bids']})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/coingecko/<path:simbolo>')
@login_required
def api_coingecko(simbolo):
    try:
        simbolo = simbolo.replace('-', '/').replace('_', '/')
        coin_id = COINGECKO_IDS.get(simbolo)
        if not coin_id:
            return jsonify({'ok': False, 'erro': 'Moeda não mapeada'})
        r = req.get(f'https://api.coingecko.com/api/v3/coins/{coin_id}?localization=false&tickers=false&community_data=true&developer_data=false', timeout=8)
        if r.status_code != 200:
            return jsonify({'ok': False, 'erro': f'Status {r.status_code}'})
        d = r.json(); md = d.get('market_data', {})
        return jsonify({'ok': True, 'dados': {
            'rank': d.get('market_cap_rank', '?'),
            'sentiment_up': d.get('sentiment_votes_up_percentage', 0),
            'sentiment_dn': d.get('sentiment_votes_down_percentage', 0),
            'market_cap': md.get('market_cap', {}).get('usd', 0),
            'ath': md.get('ath', {}).get('usd', 0),
            'ath_change': md.get('ath_change_percentage', {}).get('usd', 0),
            'circulating_supply': md.get('circulating_supply', 0),
        }})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/coingecko/global')
@login_required
def api_coingecko_global():
    try:
        r = req.get('https://api.coingecko.com/api/v3/global', timeout=8)
        d = r.json().get('data', {})
        return jsonify({'ok': True, 'dados': {
            'btc_dominance': d.get('market_cap_percentage', {}).get('btc', 0),
            'eth_dominance': d.get('market_cap_percentage', {}).get('eth', 0),
            'total_market_cap': d.get('total_market_cap', {}).get('usd', 0),
            'market_cap_change': d.get('market_cap_change_percentage_24h_usd', 0),
            'active_cryptos': d.get('active_cryptocurrencies', 0),
        }})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/alertas', methods=['GET'])
@login_required
def get_alertas():
    return jsonify({'ok': True, 'alertas': ler_alertas()})

@app.route('/api/alertas', methods=['POST'])
@login_required
def add_alerta():
    try:
        d = request.json; alertas = ler_alertas()
        alerta = {'id': len(alertas)+1, 'par': d['par'], 'condicao': d['condicao'], 'preco': float(d['preco']), 'ativo': True, 'disparado': False}
        alertas.append(alerta); salvar_alertas(alertas)
        return jsonify({'ok': True, 'alerta': alerta})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/alertas/<int:alerta_id>', methods=['DELETE'])
@login_required
def del_alerta(alerta_id):
    try:
        salvar_alertas([a for a in ler_alertas() if a['id'] != alerta_id])
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/alertas/checar', methods=['POST'])
@login_required
def checar_alertas():
    try:
        d = request.json; preco = float(d['preco']); par = d['par']
        alertas = ler_alertas(); disparados = []
        for a in alertas:
            if a['par']==par and a['ativo'] and not a['disparado']:
                if (a['condicao']=='acima' and preco>=a['preco']) or (a['condicao']=='abaixo' and preco<=a['preco']):
                    a['disparado']=True; disparados.append(a)
        salvar_alertas(alertas)
        return jsonify({'ok': True, 'disparados': disparados})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/ordem', methods=['POST'])
@login_required
def api_ordem():
    try:
        d = request.json; par,lado,tipo = d['par'],d['lado'],d['tipo']
        preco_atual = float(d.get('preco_atual',0))
        qtd = calcular_quantidade_por_usdt(preco_atual, float(d['valor_usdt']))
        res = executar_ordem_mercado(par,lado,qtd) if tipo=='mercado' else executar_ordem_limite(par,lado,qtd,float(d.get('preco_limite',preco_atual)))
        if res['sucesso']: registrar_trade(par,lado.upper(),tipo.capitalize(),qtd,preco_atual)
        return jsonify(res)
    except Exception as e:
        return jsonify({'sucesso': False, 'erro': str(e)})

@app.route('/api/trades', methods=['GET'])
@login_required
def api_trades():
    try:
        df = carregar_trades(); resumo = calcular_resumo(df)
        trades = df.fillna('').to_dict(orient='records')
        historico = df.groupby('data')['valor_usdt'].sum().reset_index().to_dict(orient='records') if not df.empty and 'data' in df.columns else []
        return jsonify({'ok': True, 'trades': trades, 'resumo': resumo, 'historico': historico})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/trades', methods=['POST'])
@login_required
def api_add_trade():
    try:
        d = request.json
        registrar_trade(d['par'],d['lado'],d['tipo'],float(d['quantidade']),float(d['preco']),d.get('nota',''))
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

if __name__ == '__main__':
    app.run(debug=True, port=5000)
