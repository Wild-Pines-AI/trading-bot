# AI-Driven 0DTE Options Trading Bot

An AI-powered trading bot for 0-day-to-expiration (0DTE) options on SPY and QQQ, built with Node.js and connected to Alpaca's paper trading API.

## Current Status

**Phase**: Foundation & Testing
**Mode**: Paper Trading
**Account**: Alpaca ($100k virtual)

## Features

### Implemented
- Real-time options trading via Alpaca API
- Momentum-based entry signals (1-minute bars)
- ATM option selection with liquidity filters
- Take profit (20%) / Stop loss (50%)
- Position stacking prevention
- Auto-start on market open
- Real-time web dashboard
- Email/desktop notifications

### In Development
- ML-based signal prediction
- Claude AI market analysis
- Backtesting framework
- Advanced risk management
- Performance analytics

## Quick Start

```bash
# Install dependencies
npm install

# Configure environment
cp .env.example .env
# Add your Alpaca API keys to .env

# Start the bot
node server.js
```

## Dashboard

Access at: http://localhost:3000

Features:
- Portfolio value tracking
- Position monitoring
- Trade history
- Performance chart
- Manual trade buttons

## Configuration

Edit `server.js` CONFIG section:

```javascript
let CONFIG = {
    tradingMode: 'options',
    optionsSymbols: ['SPY', 'QQQ'],
    takeProfitPercent: 0.20,    // 20%
    stopLossPercent: 0.50,      // 50%
    maxContractsPerTrade: 2,
    tradingAmount: 500,
    maxTotalPositions: 3,
    cycleIntervalMs: 60000,     // 1 minute
};
```

## Project Structure

```
trading-bot/
├── server.js                      # Main bot application
├── package.json
├── .env                           # API keys (not in git)
├── README.md                      # This file
├── DEVELOPMENT_TRACKER.md         # Progress tracking
├── AI_TRADING_IMPLEMENTATION_PLAN.md  # Full implementation plan
└── public/
    └── index.html                 # Dashboard UI
```

## Documentation

- **[Development Tracker](DEVELOPMENT_TRACKER.md)** - Progress checklist and status
- **[Implementation Plan](AI_TRADING_IMPLEMENTATION_PLAN.md)** - Full technical roadmap

## Roadmap

1. **Data & Backtesting** - Historical data, backtesting engine
2. **ML Integration** - Train prediction models
3. **Risk Management** - Dynamic sizing, circuit breakers
4. **Claude AI** - Sentiment analysis integration
5. **Analytics** - Enhanced metrics and reporting
6. **Advanced Strategies** - Multi-timeframe, ensemble models

## Safety Features

- Paper trading only (no real money risk)
- Position limits (max 3 positions)
- Liquidity checks (min $0.05 bid)
- ATM-only options (0.5% from current price)
- Market hours only trading

## Environment Variables

```
ALPACA_API_KEY=your_key
ALPACA_SECRET_KEY=your_secret
EMAIL_USER=your_email@gmail.com
EMAIL_PASS=your_app_password
```

## Technologies

- **Runtime**: Node.js
- **Broker API**: Alpaca
- **Frontend**: HTML/CSS/JavaScript
- **Real-time**: Socket.IO
- **Charts**: Chart.js

## Disclaimer

This is experimental software for educational purposes. Options trading involves significant risk. Past performance does not guarantee future results. Only trade with money you can afford to lose.

## License

Private - Not for distribution

---

*Project started: January 2026*
