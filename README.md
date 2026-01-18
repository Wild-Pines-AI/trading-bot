# 0DTE Options Scalping Bot

An AI-powered trading bot for 0-day-to-expiration (0DTE) options on SPY and QQQ, featuring a multi-strategy arena and real-time dashboard.

![Dashboard](https://img.shields.io/badge/Dashboard-Live-green) ![Node.js](https://img.shields.io/badge/Node.js-18+-blue) ![License](https://img.shields.io/badge/License-MIT-yellow)

## Features

- **0DTE Options Trading** - Scalps same-day expiration options on SPY and QQQ
- **Multi-Strategy Arena** - Run multiple virtual strategies with independent $500 bankrolls
- **Real-time Dashboard** - Premium glassmorphism UI with live Socket.io updates
- **AI Trading Assistant** - Chat with Claude AI about trades, strategies, and market analysis
- **ML Signal Prediction** - Machine learning-based entry signals
- **Risk Management** - Configurable take-profit (20%) and stop-loss (50%) levels
- **Market Hours Detection** - Auto-starts when market opens, pauses when closed
- **Performance Analytics** - Sharpe ratio, profit factor, max drawdown, win rate

## Quick Start

### Prerequisites

- Node.js 18+
- Alpaca account (paper or live)
- Anthropic API key (optional, for AI assistant)

### Installation

```bash
git clone https://github.com/Wild-Pines-AI/trading-bot.git
cd trading-bot
npm install
```

### Configuration

Create a `.env` file:

```env
ALPACA_API_KEY=your_alpaca_key
ALPACA_SECRET_KEY=your_alpaca_secret
ALPACA_BASE_URL=https://paper-api.alpaca.markets

ANTHROPIC_API_KEY=your_claude_api_key

VIRTUAL_STARTING_BALANCE=500
```

### Run

```bash
npm start
```

Open **http://localhost:3000** in your browser.

## Dashboard

The dashboard provides:

| Section | Description |
|---------|-------------|
| **Portfolio Overview** | Total value, daily P/L, buying power |
| **Position Management** | View and manage open positions |
| **Strategy Arena** | Create and monitor virtual trading strategies |
| **AI Chat** | Ask questions, get trade explanations, adjust settings |
| **Advanced Stats** | Sharpe ratio, profit factor, max drawdown |

## Multi-Strategy Arena

Create virtual strategies with independent bankrolls to test different approaches:

- Each strategy starts with $500 virtual balance
- Track P/L, win rate, and ROI independently
- Compare strategy performance side-by-side
- Switch dashboard view between real account and strategies

## Architecture

```
trading-bot/
├── server.js              # Express server + Socket.io + trading logic
├── lib/
│   ├── alpaca.js          # Alpaca API wrapper
│   ├── options.js         # Options chain analysis
│   ├── ml-predictor.js    # ML signal generation
│   ├── claude-analyst.js  # Claude AI integration
│   ├── analytics.js       # Performance tracking
│   ├── risk-manager.js    # Position sizing & limits
│   └── strategy-manager.js # Multi-strategy arena
├── public/
│   └── index.html         # Dashboard UI
└── data/
    └── strategies.json    # Strategy persistence
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/api/status` | GET | Bot status and config |
| `/api/account` | GET | Alpaca account info |
| `/api/positions` | GET | Current positions |
| `/api/strategies` | GET | All strategies |
| `/api/strategies` | POST | Create new strategy |
| `/api/strategies/:id` | DELETE | Delete strategy |
| `/api/strategies/:id/reset` | POST | Reset strategy balance |
| `/api/chat` | POST | AI assistant chat |

## Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `tradingAmount` | 500 | Amount per trade |
| `takeProfitPercent` | 0.20 | Take profit at 20% gain |
| `stopLossPercent` | 0.50 | Stop loss at 50% loss |
| `cycleIntervalMs` | 60000 | Trading cycle (1 minute) |
| `optionsSymbols` | SPY, QQQ | Symbols to trade |
| `maxTotalPositions` | 3 | Max concurrent positions |

## Safety Features

- Paper trading mode by default
- Position limits (max 3 positions)
- Liquidity checks (min $0.05 bid)
- ATM-only options (0.5% from current price)
- Market hours enforcement

## Technologies

- **Runtime**: Node.js
- **Broker**: Alpaca API
- **AI**: Claude (Anthropic)
- **Real-time**: Socket.IO
- **Frontend**: Vanilla JS with Chart.js
- **Styling**: CSS Glassmorphism

## Risk Warning

⚠️ **This bot is for educational purposes.** Options trading involves significant risk of loss. Paper trade first and never risk money you can't afford to lose.

## License

MIT

---

*Built with Claude AI assistance*
