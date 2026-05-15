from flask import Flask, jsonify, render_template, request
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from conexao.cliente import buscar_preco, buscar_candles, buscar_orderbook, buscar_saldo
from trading.ordens import executar_ordem_mercado, executar_ordem_limite, calcular_quantidade_por_usdt
from trading.historico import registrar_trade, carregar_trades, calcular_resumo

app = Flask(__name__, template_folder='templates', static_folder='static')

# ─── Páginas ──────────────────────────────────────────────────────────────────
@app.route('/')
def index():
    return render_template('index.html')

# ─── API: Preço ───────────────────────────────────────────────────────────────
@app.route('/api/preco/<path:simbolo>')
def api_preco(simbolo):
    try:
        simbolo = simbolo.replace('-', '/')
        dados = buscar_preco(simbolo)
        return jsonify({'ok': True, 'dados': dados})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

# ─── API: Candles ─────────────────────────────────────────────────────────────
@app.route('/api/candles/<path:simbolo>')
def api_candles(simbolo):
    try:
        simbolo = simbolo.replace('-', '/')
        tf = request.args.get('tf', '1h')
        lim = int(request.args.get('lim', 150))
        candles = buscar_candles(simbolo, tf, lim)
        return jsonify({'ok': True, 'candles': candles})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

# ─── API: Orderbook ───────────────────────────────────────────────────────────
@app.route('/api/orderbook/<path:simbolo>')
def api_orderbook(simbolo):
    try:
        simbolo = simbolo.replace('-', '/')
        ob = buscar_orderbook(simbolo, limite=12)
        return jsonify({'ok': True, 'asks': ob['asks'], 'bids': ob['bids']})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

# ─── API: Ordem ───────────────────────────────────────────────────────────────
@app.route('/api/ordem', methods=['POST'])
def api_ordem():
    try:
        d = request.json
        par = d['par']
        lado = d['lado']
        tipo = d['tipo']
        valor_usdt = float(d['valor_usdt'])
        preco_atual = float(d.get('preco_atual', 0))
        qtd = calcular_quantidade_por_usdt(preco_atual, valor_usdt)

        if tipo == 'mercado':
            res = executar_ordem_mercado(par, lado, qtd)
        else:
            preco_limite = float(d.get('preco_limite', preco_atual))
            res = executar_ordem_limite(par, lado, qtd, preco_limite)

        if res['sucesso']:
            registrar_trade(par, lado.upper(), tipo.capitalize(), qtd, preco_atual)

        return jsonify(res)
    except Exception as e:
        return jsonify({'sucesso': False, 'erro': str(e)})

# ─── API: Histórico ───────────────────────────────────────────────────────────
@app.route('/api/trades')
def api_trades():
    try:
        df = carregar_trades()
        resumo = calcular_resumo(df)
        trades = df.fillna('').to_dict(orient='records')
        return jsonify({'ok': True, 'trades': trades, 'resumo': resumo})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

@app.route('/api/trades', methods=['POST'])
def api_add_trade():
    try:
        d = request.json
        registrar_trade(d['par'], d['lado'], d['tipo'], float(d['quantidade']), float(d['preco']), d.get('nota',''))
        return jsonify({'ok': True})
    except Exception as e:
        return jsonify({'ok': False, 'erro': str(e)})

if __name__ == '__main__':
    app.run(debug=True, port=5000)
