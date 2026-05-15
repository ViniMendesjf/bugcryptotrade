import pandas as pd
import os
from datetime import datetime

ARQUIVO_TRADES = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'trades.csv')

COLUNAS = ['data', 'hora', 'par', 'lado', 'tipo', 'quantidade', 'preco', 'valor_usdt', 'resultado_usdt', 'nota']

def garantir_arquivo():
    os.makedirs(os.path.dirname(ARQUIVO_TRADES), exist_ok=True)
    if not os.path.exists(ARQUIVO_TRADES):
        pd.DataFrame(columns=COLUNAS).to_csv(ARQUIVO_TRADES, index=False)

def registrar_trade(par, lado, tipo, quantidade, preco, nota=''):
    garantir_arquivo()
    valor_usdt = quantidade * preco
    agora = datetime.now()
    novo = {
        'data': agora.strftime('%d/%m/%Y'),
        'hora': agora.strftime('%H:%M:%S'),
        'par': par,
        'lado': lado.upper(),
        'tipo': tipo,
        'quantidade': quantidade,
        'preco': preco,
        'valor_usdt': round(valor_usdt, 2),
        'resultado_usdt': '',   # preenchido depois no fechamento
        'nota': nota,
    }
    df = pd.read_csv(ARQUIVO_TRADES)
    df = pd.concat([df, pd.DataFrame([novo])], ignore_index=True)
    df.to_csv(ARQUIVO_TRADES, index=False)
    return novo

def carregar_trades():
    garantir_arquivo()
    df = pd.read_csv(ARQUIVO_TRADES)
    return df

def calcular_resumo(df):
    if df.empty:
        return {}
    total = len(df)
    compras = len(df[df['lado'] == 'BUY'])
    vendas = len(df[df['lado'] == 'SELL'])
    volume = df['valor_usdt'].sum()
    pares = df['par'].value_counts().to_dict()
    return {
        'total_trades': total,
        'compras': compras,
        'vendas': vendas,
        'volume_total': volume,
        'pares': pares,
    }

def deletar_trade(indice):
    garantir_arquivo()
    df = pd.read_csv(ARQUIVO_TRADES)
    df = df.drop(index=indice).reset_index(drop=True)
    df.to_csv(ARQUIVO_TRADES, index=False)
