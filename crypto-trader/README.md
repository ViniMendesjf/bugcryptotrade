# 🪙 Crypto Trader

Sistema de trading visual para Crypto.com com gráficos de candlestick, order book e execução de ordens.

## Estrutura

```
crypto-trader/
├── conexao/
│   └── cliente.py        # Conexão com API Crypto.com (ccxt)
├── trading/
│   └── ordens.py         # Lógica de compra/venda
├── dashboard/
│   └── app.py            # Interface visual (Streamlit)
├── .env                  # Suas API keys (não commitar!)
├── requirements.txt
└── README.md
```

## Instalação

```bash
# 1. Crie e ative o ambiente virtual
python -m venv venv
venv\Scripts\activate        # Windows
# source venv/bin/activate   # Linux/Mac

# 2. Instale as dependências
pip install -r requirements.txt
```

## Configuração

Edite o arquivo `.env` com suas chaves da Crypto.com:

```
CRYPTO_API_KEY=sua_api_key_real
CRYPTO_SECRET_KEY=sua_secret_key_real
```

> As chaves só são necessárias para comprar/vender e ver saldo.
> Os gráficos e preços funcionam sem autenticação.

## Rodando

```bash
# Da pasta raiz do projeto:
streamlit run dashboard/app.py
```

Acesse: http://localhost:8501

## Funcionalidades

| Recurso | Sem API Key | Com API Key |
|---|---|---|
| Gráfico candlestick | ✅ | ✅ |
| Preços em tempo real | ✅ | ✅ |
| Order Book | ✅ | ✅ |
| Indicadores (MA20/MA50) | ✅ | ✅ |
| Ver saldo | ❌ | ✅ |
| Comprar (mercado/limite) | ❌ | ✅ |
| Vender (mercado/limite) | ❌ | ✅ |
| Ordens abertas | ❌ | ✅ |

## ⚠️ Aviso

Este sistema é para fins educacionais. Operar criptomoedas envolve riscos financeiros significativos.
