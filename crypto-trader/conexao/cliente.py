import ccxt
import os
from dotenv import load_dotenv

load_dotenv()

def criar_cliente(autenticado=False):
    """Cria cliente da Crypto.com. autenticado=True usa API keys do .env"""
    config = {}
    if autenticado:
        config = {
            'apiKey': os.getenv('CRYPTO_API_KEY'),
            'secret': os.getenv('CRYPTO_SECRET_KEY'),
        }
    cliente = ccxt.cryptocom(config)
    return cliente

def buscar_preco(simbolo='BTC/USDT'):
    cliente = criar_cliente()
    ticker = cliente.fetch_ticker(simbolo)
    return {
        'simbolo': simbolo,
        'preco_atual': ticker['last'],
        'maior_24h': ticker['high'],
        'menor_24h': ticker['low'],
        'volume_24h': ticker['quoteVolume'],
        'variacao_24h': ticker['percentage'],
    }

def buscar_candles(simbolo='BTC/USDT', timeframe='1h', limite=100):
    cliente = criar_cliente()
    candles = cliente.fetch_ohlcv(simbolo, timeframe, limit=limite)
    return candles

def buscar_orderbook(simbolo='BTC/USDT', limite=10):
    cliente = criar_cliente()
    ob = cliente.fetch_order_book(simbolo, limit=limite)
    return ob

def buscar_saldo():
    """Requer API key autenticada"""
    cliente = criar_cliente(autenticado=True)
    saldo = cliente.fetch_balance()
    # Filtra apenas moedas com saldo > 0
    resultado = {}
    for moeda, valores in saldo['total'].items():
        if valores > 0:
            resultado[moeda] = {
                'total': valores,
                'livre': saldo['free'].get(moeda, 0),
                'usado': saldo['used'].get(moeda, 0),
            }
    return resultado

if __name__ == '__main__':
    dados = buscar_preco('BTC/USDT')
    print(f"📊 {dados['simbolo']}")
    print(f"💰 Preço atual:  $ {dados['preco_atual']:,.2f}")
    print(f"📈 Maior 24h:    $ {dados['maior_24h']:,.2f}")
    print(f"📉 Menor 24h:    $ {dados['menor_24h']:,.2f}")
    print(f"📦 Volume 24h:   $ {dados['volume_24h'] or 0:,.2f}")
    print(f"📊 Variação 24h:   {dados['variacao_24h'] or 0:,.2f}%")
