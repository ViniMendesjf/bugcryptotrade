import ccxt
import os
from conexao.cliente import criar_cliente

def executar_ordem_mercado(simbolo, lado, quantidade):
    """
    Executa ordem a mercado.
    lado: 'buy' ou 'sell'
    quantidade: em unidade da moeda base (ex: 0.001 BTC)
    """
    cliente = criar_cliente(autenticado=True)
    try:
        ordem = cliente.create_order(
            symbol=simbolo,
            type='market',
            side=lado,
            amount=quantidade
        )
        return {'sucesso': True, 'ordem': ordem}
    except ccxt.InsufficientFunds as e:
        return {'sucesso': False, 'erro': f'Saldo insuficiente: {str(e)}'}
    except ccxt.InvalidOrder as e:
        return {'sucesso': False, 'erro': f'Ordem inválida: {str(e)}'}
    except Exception as e:
        return {'sucesso': False, 'erro': str(e)}

def executar_ordem_limite(simbolo, lado, quantidade, preco):
    """
    Executa ordem limite.
    preco: preço alvo em USDT
    """
    cliente = criar_cliente(autenticado=True)
    try:
        ordem = cliente.create_order(
            symbol=simbolo,
            type='limit',
            side=lado,
            amount=quantidade,
            price=preco
        )
        return {'sucesso': True, 'ordem': ordem}
    except ccxt.InsufficientFunds as e:
        return {'sucesso': False, 'erro': f'Saldo insuficiente: {str(e)}'}
    except Exception as e:
        return {'sucesso': False, 'erro': str(e)}

def listar_ordens_abertas(simbolo=None):
    cliente = criar_cliente(autenticado=True)
    try:
        ordens = cliente.fetch_open_orders(simbolo)
        return {'sucesso': True, 'ordens': ordens}
    except Exception as e:
        return {'sucesso': False, 'erro': str(e)}

def cancelar_ordem(simbolo, ordem_id):
    cliente = criar_cliente(autenticado=True)
    try:
        resultado = cliente.cancel_order(ordem_id, simbolo)
        return {'sucesso': True, 'resultado': resultado}
    except Exception as e:
        return {'sucesso': False, 'erro': str(e)}

def calcular_quantidade_por_usdt(preco_atual, valor_usdt):
    """Calcula quanto da moeda base comprar com X USDT"""
    return valor_usdt / preco_atual
