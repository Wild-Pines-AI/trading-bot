require('dotenv').config();
const express = require('express');
const http = require('http');
const fs = require('fs');
const { Server } = require('socket.io');
const path = require('path');
const Alpaca = require('@alpacahq/alpaca-trade-api');
const nodemailer = require('nodemailer');
const notifier = require('node-notifier');

// ML Predictor for enhanced signals
let mlPredictor = null;
try {
    mlPredictor = require('./lib/ml-predictor');
    console.log('ML Predictor loaded successfully');
} catch (e) {
    console.log('ML Predictor not available:', e.message);
}

// Claude AI Analyst for market sentiment
let claudeAnalyst = null;
try {
    const { getClaudeAnalyst } = require('./lib/claude-analyst');
    claudeAnalyst = getClaudeAnalyst();
    if (claudeAnalyst.isReady()) {
        console.log('Claude Analyst loaded successfully');
    } else {
        console.log('Claude Analyst: API key not configured (optional)');
    }
} catch (e) {
    console.log('Claude Analyst not available:', e.message);
}

// Analytics Engine for performance tracking
let analyticsEngine = null;
try {
    const { getAnalyticsEngine } = require('./lib/analytics-engine');
    analyticsEngine = getAnalyticsEngine();
    console.log('Analytics Engine loaded successfully');
} catch (e) {
    console.log('Analytics Engine not available:', e.message);
}

// Advanced Strategies for multi-timeframe and ensemble analysis
let advancedStrategies = null;
// Will be initialized after alpaca is created

// Risk Manager for position sizing and circuit breakers
let riskManager = null;
try {
    const { getRiskManager } = require('./lib/risk-manager');
    riskManager = getRiskManager({
        // Position sizing
        maxRiskPerTrade: 0.02,        // 2% max risk per trade
        basePositionSize: 500,         // Default $500 per trade
        useVolatilityAdjustment: true,

        // Circuit breakers
        dailyLossLimit: 0.05,          // 5% daily loss limit
        maxConsecutiveLosses: 3,       // Pause after 3 losses
        maxDrawdown: 0.15,             // 15% max drawdown
        positionTimeoutMinutes: 45,    // No new trades 45 min before close

        // Market regime (VIX thresholds)
        highVixThreshold: 25,
        lowVixThreshold: 15,
        extremeVixThreshold: 50,

        // Stop loss options
        useTrailingStop: false,        // Disabled by default
        trailingStopPercent: 0.30,
        breakEvenAfterProfit: 0.10
    });
    console.log('Risk Manager loaded successfully');
} catch (e) {
    console.log('Risk Manager not available:', e.message);
}

// Strategy Manager for multi-strategy comparison
let strategyManager = null;
try {
    const { getStrategyManager } = require('./lib/strategy-manager');
    strategyManager = getStrategyManager({ defaultBalance: 500 });
    // Create default strategies if none exist
    strategyManager.createDefaultStrategies();
    console.log('Strategy Manager loaded successfully');
} catch (e) {
    console.log('Strategy Manager not available:', e.message);
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = 3000;

// Virtual starting balance - tracks P/L from this starting point
const VIRTUAL_STARTING_BALANCE = process.env.VIRTUAL_STARTING_BALANCE ? parseFloat(process.env.VIRTUAL_STARTING_BALANCE) : null;
if (VIRTUAL_STARTING_BALANCE) {
    console.log(`💰 Virtual Starting Balance: $${VIRTUAL_STARTING_BALANCE.toFixed(2)}`);
}

// Get cumulative P/L from trade journal
function getCumulativePnL() {
    try {
        const journalPath = path.join(__dirname, 'data', 'analytics', 'trade_journal.json');
        if (fs.existsSync(journalPath)) {
            const trades = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
            return trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
        }
    } catch (e) {
        console.log('Could not read trade journal for P/L:', e.message);
    }
    return 0;
}

// Get current virtual balance
function getVirtualBalance() {
    if (!VIRTUAL_STARTING_BALANCE) return null;
    return VIRTUAL_STARTING_BALANCE + getCumulativePnL();
}

// Alpaca setup
const alpaca = new Alpaca({
    keyId: process.env.ALPACA_API_KEY,
    secretKey: process.env.ALPACA_SECRET_KEY,
    paper: true,
});

// Initialize Advanced Strategies now that alpaca is available
try {
    const { AdvancedStrategies } = require('./lib/advanced-strategies');
    advancedStrategies = new AdvancedStrategies(alpaca);
    console.log('Advanced Strategies loaded successfully');
} catch (e) {
    console.log('Advanced Strategies not available:', e.message);
}

// For options API calls
const ALPACA_BASE = 'https://paper-api.alpaca.markets';
const ALPACA_DATA = 'https://data.alpaca.markets';

// Email setup
const emailTransporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

// === CONFIGURATION - 0DTE OPTIONS SCALPING ===
let CONFIG = {
    // Options settings
    tradingMode: 'options', // 'options' or 'stocks'
    optionsSymbols: ['SPY', 'QQQ'], // Underlying symbols for 0DTE
    optionType: 'both', // 'call', 'put', or 'both'

    // Scalping settings
    takeProfitPercent: 0.20, // 20% profit target
    stopLossPercent: 0.50, // 50% stop loss
    maxContractsPerTrade: 2, // Max contracts per trade
    tradingAmount: 500, // Max $ per trade

    // Position limits
    maxTotalPositions: 3,

    // Trading windows (EST)
    tradeFirstHour: true, // 9:30-10:30 AM
    tradeLastHour: true, // 3:00-4:00 PM
    tradeMidDay: true, // 10:30 AM - 3:00 PM (enabled)

    // Cycle speed
    cycleIntervalMs: 60 * 1000, // 1 minute cycles (fast scalping)

    // ML Enhancement settings
    useMLFilter: false,          // DISABLED - no ML filtering
    mlConfidenceThreshold: 0.55, // Min ML confidence to trade
    logMLDecisions: true,        // Log ML filter decisions

    // Claude AI settings
    useClaudeAnalysis: false,    // DISABLED - no Claude analysis
    claudeVetoEnabled: false,    // DISABLED - no Claude veto
    claudeAnalysisInterval: 300000, // 5 minutes between full analyses

    // Advanced Strategies settings
    useAdvancedStrategies: true,  // Use multi-timeframe and ensemble analysis
    requireConfluence: false,     // Require multi-TF confluence for trades
    minConfluenceScore: 0.15,     // Minimum confluence score to trade

    // Legacy stock settings
    watchlist: ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'SPY', 'QQQ', 'AMD'],

    isRunning: false,
};

// Trade history and state
let tradeHistory = [];
let alerts = [];
let optionPositions = []; // Track our option entries for P/L
let latestClaudeAnalysis = null; // Store latest Claude analysis for dashboard

// === HELPER FUNCTIONS ===

async function sendEmail(subject, body) {
    try {
        await emailTransporter.sendMail({
            from: process.env.EMAIL_USER,
            to: process.env.EMAIL_TO,
            subject: `🤖 Trading Bot: ${subject}`,
            text: body,
            html: `<div style="font-family: Arial, sans-serif; padding: 20px; background: #1a1a2e; color: #eee; border-radius: 10px;">
                <h2 style="color: #10b981; margin-top: 0;">Trading Bot Alert</h2>
                <h3 style="color: #fff;">${subject}</h3>
                <pre style="background: #16213e; padding: 15px; border-radius: 5px; white-space: pre-wrap;">${body}</pre>
                <p style="color: #888; font-size: 12px; margin-bottom: 0;">Sent from your AI Trading Bot</p>
            </div>`
        });
    } catch (error) {
        console.error('Email failed:', error.message);
    }
}

async function sendAlert(title, message) {
    const timestamp = new Date().toISOString();
    const alert = { title, message, timestamp };
    alerts.unshift(alert);
    if (alerts.length > 50) alerts.pop();

    io.emit('alert', alert);
    console.log(`🔔 ${title}: ${message}`);

    notifier.notify({
        title: `Trading Bot: ${title}`,
        message: message,
        sound: true
    });

    await sendEmail(title, `${message}\n\nTime: ${new Date().toLocaleString()}`);
}

async function getAccount() {
    try {
        const account = await alpaca.getAccount();

        // Apply virtual balance if configured (tracks P/L from starting balance)
        const virtualBalance = getVirtualBalance();
        if (virtualBalance !== null && account) {
            account.cash = virtualBalance.toString();
            account.equity = virtualBalance.toString();
            account.buying_power = (virtualBalance * 2).toString();
            account.portfolio_value = virtualBalance.toString();
        }

        return account;
    } catch (error) {
        console.error('Error getting account:', error.message);
        return null;
    }
}

async function getPositions() {
    try {
        return await alpaca.getPositions();
    } catch (error) {
        console.error('Error getting positions:', error.message);
        return [];
    }
}

async function isMarketOpen() {
    try {
        const clock = await alpaca.getClock();
        return { isOpen: clock.is_open, nextOpen: clock.next_open, nextClose: clock.next_close };
    } catch (error) {
        return { isOpen: false };
    }
}

async function getLatestPrice(symbol) {
    try {
        const trade = await alpaca.getLatestTrade(symbol);
        return trade.Price || trade.p;
    } catch (error) {
        return null;
    }
}

async function getVixPrice() {
    // Try to get VIX price for market regime detection
    // Note: VIX itself isn't tradeable on Alpaca, but we can use UVXY or VXX as proxy
    try {
        // Try UVXY first (leveraged VIX ETF)
        const uvxy = await alpaca.getLatestTrade('UVXY');
        if (uvxy) {
            // UVXY ~10 = VIX ~15, UVXY ~15 = VIX ~20, UVXY ~25 = VIX ~30 (rough approximation)
            const uvxyPrice = uvxy.Price || uvxy.p;
            const estimatedVix = uvxyPrice * 1.2; // Rough conversion
            return estimatedVix;
        }
    } catch (e) {
        // Fallback - use SPY volatility as proxy
        try {
            const bars = await alpaca.getBarsV2('SPY', { timeframe: '1Hour', limit: 20 });
            const barArray = [];
            for await (const bar of bars) {
                barArray.push(bar);
            }
            if (barArray.length >= 10) {
                const closes = barArray.map(b => b.ClosePrice || b.c);
                let sumSquared = 0;
                for (let i = 1; i < closes.length; i++) {
                    const ret = Math.log(closes[i] / closes[i - 1]);
                    sumSquared += ret * ret;
                }
                const hourlyVol = Math.sqrt(sumSquared / (closes.length - 1));
                // Annualize and convert to VIX-like number
                const annualVol = hourlyVol * Math.sqrt(252 * 6.5) * 100;
                return Math.max(10, Math.min(50, annualVol)); // Clamp to reasonable range
            }
        } catch (e2) {
            // Default to normal conditions if we can't get VIX
        }
    }
    return 18; // Default to normal VIX
}

// === TRADING WINDOW CHECK ===

function isInTradingWindow() {
    const now = new Date();
    const hours = now.getHours();
    const minutes = now.getMinutes();
    const timeInMinutes = hours * 60 + minutes;

    // Market hours: 9:30 AM - 4:00 PM EST
    const marketOpen = 9 * 60 + 30; // 9:30 AM
    const firstHourEnd = 10 * 60 + 30; // 10:30 AM
    const lastHourStart = 15 * 60; // 3:00 PM
    const marketClose = 16 * 60; // 4:00 PM

    // Check if we're in a valid trading window
    if (CONFIG.tradeFirstHour && timeInMinutes >= marketOpen && timeInMinutes <= firstHourEnd) {
        return { inWindow: true, window: 'FIRST_HOUR' };
    }
    if (CONFIG.tradeLastHour && timeInMinutes >= lastHourStart && timeInMinutes < marketClose) {
        return { inWindow: true, window: 'LAST_HOUR' };
    }
    if (CONFIG.tradeMidDay && timeInMinutes > firstHourEnd && timeInMinutes < lastHourStart) {
        return { inWindow: true, window: 'MID_DAY' };
    }

    return { inWindow: false, window: 'NONE' };
}

// === OPTIONS FUNCTIONS ===

function getTodayDate() {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function formatOptionSymbol(underlying, expDate, type, strike) {
    // Format: SPY250115C00600000
    // underlying + YYMMDD + C/P + strike*1000 padded to 8 digits
    const date = expDate.replace(/-/g, '').slice(2); // YYMMDD
    const strikeStr = String(Math.round(strike * 1000)).padStart(8, '0');
    return `${underlying}${date}${type}${strikeStr}`;
}

async function get0DTEOptions(underlying) {
    try {
        const today = getTodayDate();
        const price = await getLatestPrice(underlying);
        if (!price) return [];

        // Calculate strike range (within 3% of current price)
        const minStrike = Math.floor(price * 0.97);
        const maxStrike = Math.ceil(price * 1.03);

        // Get options contracts expiring today with strike range filter
        const response = await fetch(
            `${ALPACA_BASE}/v2/options/contracts?underlying_symbols=${underlying}&expiration_date=${today}&status=active&strike_price_gte=${minStrike}&strike_price_lte=${maxStrike}`,
            {
                headers: {
                    'APCA-API-KEY-ID': process.env.ALPACA_API_KEY,
                    'APCA-API-SECRET-KEY': process.env.ALPACA_SECRET_KEY
                }
            }
        );

        if (!response.ok) {
            console.error('Options API error:', response.status, await response.text());
            return [];
        }

        const data = await response.json();
        const contracts = data.option_contracts || data || [];

        // Filter to near-the-money options (within 2% of current price)
        // Wider filter for more opportunities
        console.log(`API returned ${contracts.length} total contracts for ${underlying}`);
        if (contracts.length > 0) {
            const strikes = contracts.slice(0, 5).map(c => parseFloat(c.strike_price));
            console.log(`Sample strikes: ${strikes.join(', ')} (price: $${price.toFixed(2)})`);
        }
        const nearATM = contracts.filter(c => {
            const strike = parseFloat(c.strike_price);
            const pctDiff = Math.abs((strike - price) / price);
            return pctDiff <= 0.02; // Within 2% - wider for more options
        });

        // Sort by proximity to current price (ATM first = best liquidity)
        nearATM.sort((a, b) => {
            const aStrike = parseFloat(a.strike_price);
            const bStrike = parseFloat(b.strike_price);
            const aDiff = Math.abs(aStrike - price);
            const bDiff = Math.abs(bStrike - price);
            return aDiff - bDiff; // Closest to ATM first
        });

        console.log(`Found ${nearATM.length} near-ATM 0DTE options for ${underlying} @ $${price.toFixed(2)}`);
        return nearATM;

    } catch (error) {
        console.error('Error getting 0DTE options:', error.message);
        return [];
    }
}

async function getOptionQuote(optionSymbol) {
    try {
        const response = await fetch(
            `${ALPACA_DATA}/v1beta1/options/quotes/latest?symbols=${optionSymbol}&feed=indicative`,
            {
                headers: {
                    'APCA-API-KEY-ID': process.env.ALPACA_API_KEY,
                    'APCA-API-SECRET-KEY': process.env.ALPACA_SECRET_KEY
                }
            }
        );

        if (!response.ok) return null;

        const data = await response.json();
        const quote = data.quotes?.[optionSymbol];
        if (!quote) return null;

        return {
            bid: quote.bp,
            ask: quote.ap,
            mid: (quote.bp + quote.ap) / 2
        };
    } catch (error) {
        return null;
    }
}

async function analyzeOptionsSignal(underlying) {
    try {
        const price = await getLatestPrice(underlying);
        if (!price) return { signal: 'HOLD', reason: 'No price data' };

        // Get 1-minute bars for momentum
        const bars = await alpaca.getBarsV2(underlying, { timeframe: '1Min', limit: 10 });
        const barArray = [];
        for await (const bar of bars) {
            barArray.push(bar);
        }

        if (barArray.length < 5) {
            return { signal: 'HOLD', reason: 'Insufficient data', price };
        }

        // Calculate short-term momentum
        const closes = barArray.map(b => b.ClosePrice || b.c);
        const oldest = closes[0];
        const newest = closes[closes.length - 1];
        const momentum = ((newest - oldest) / oldest) * 100;

        // Volume analysis
        const volumes = barArray.map(b => b.Volume || b.v);
        const avgVolume = volumes.reduce((a, b) => a + b, 0) / volumes.length;
        const lastVolume = volumes[volumes.length - 1];
        const volumeSpike = lastVolume > avgVolume * 1.5;

        // Price action - last 3 bars
        const last3 = closes.slice(-3);
        const upBars = last3.filter((c, i) => i > 0 && c > last3[i - 1]).length;
        const downBars = last3.filter((c, i) => i > 0 && c < last3[i - 1]).length;

        let signal = 'HOLD';
        let reasons = [];
        let optionType = null;

        // ULTRA AGGRESSIVE MODE: Very low thresholds
        const momentumThreshold = 0.01; // 0.01% - extremely sensitive
        const barsRequired = 0; // No confirmation needed

        // Check last bar direction for quick scalps
        const lastBar = closes[closes.length - 1];
        const prevBar = closes[closes.length - 2];
        const lastMove = ((lastBar - prevBar) / prevBar) * 100;

        // BUY CALL: Any upward momentum
        if ((momentum > momentumThreshold && upBars >= barsRequired) ||
            (lastMove > 0.01 && volumeSpike) ||
            (momentum > 0.02)) {
            signal = 'BUY_CALL';
            optionType = 'C';
            reasons.push(`Momentum +${momentum.toFixed(3)}%`);
            if (upBars > 0) reasons.push(`${upBars} up bar(s)`);
            if (volumeSpike) reasons.push('🔥 Volume spike');
            if (lastMove > 0.02) reasons.push(`Last bar +${lastMove.toFixed(3)}%`);
        }
        // BUY PUT: Any downward momentum
        else if ((momentum < -momentumThreshold && downBars >= barsRequired) ||
                 (lastMove < -0.01 && volumeSpike) ||
                 (momentum < -0.02)) {
            signal = 'BUY_PUT';
            optionType = 'P';
            reasons.push(`Momentum ${momentum.toFixed(3)}%`);
            if (downBars > 0) reasons.push(`${downBars} down bar(s)`);
            if (volumeSpike) reasons.push('🔥 Volume spike');
            if (lastMove < -0.02) reasons.push(`Last bar ${lastMove.toFixed(3)}%`);
        }
        // AGGRESSIVE: If momentum is strong enough alone, trade it
        else if (Math.abs(momentum) > 0.08) {
            signal = momentum > 0 ? 'BUY_CALL' : 'BUY_PUT';
            optionType = momentum > 0 ? 'C' : 'P';
            reasons.push(`Strong momentum ${momentum.toFixed(3)}%`);
        }

        // ML Filter - check if ML recommends this trade
        let mlConfidence = null;
        let mlFiltered = false;

        if (CONFIG.useMLFilter && mlPredictor && signal !== 'HOLD') {
            try {
                const features = {
                    closeVsSma20: 0, // Would need more bars to calculate
                    closeVsSma50: 0,
                    rsi14: 50,
                    macd: 0,
                    macdSignal: 0,
                    macdHistogram: 0,
                    bbPosition: 0.5,
                    atrPercent: 1,
                    volumeRatio: volumeSpike ? 1.5 : 1.0,
                    momentum5: momentum,
                    momentum10: momentum * 1.5,
                    isGreen: lastMove > 0 ? 1 : 0
                };

                const mlResult = await mlPredictor.analyzeSignal(features, signal.includes('CALL') ? 'BUY' : 'SELL');
                mlConfidence = mlResult.confidence;

                if (mlResult.recommendation === 'AVOID') {
                    mlFiltered = true;
                    if (CONFIG.logMLDecisions) {
                        console.log(`🤖 ML FILTER: Blocked ${signal} (${(mlConfidence * 100).toFixed(0)}% profitable prob)`);
                    }
                    signal = 'HOLD';
                    reasons.push(`ML filtered (${(mlConfidence * 100).toFixed(0)}% prob)`);
                } else {
                    if (CONFIG.logMLDecisions) {
                        console.log(`🤖 ML APPROVE: ${mlResult.recommendation} (${(mlConfidence * 100).toFixed(0)}% profitable prob)`);
                    }
                    reasons.push(`ML: ${(mlConfidence * 100).toFixed(0)}% prob`);
                }
            } catch (mlError) {
                console.log('ML filter error:', mlError.message);
            }
        }

        return {
            symbol: underlying,
            signal,
            optionType,
            price,
            momentum,
            volumeSpike,
            reasons,
            mlConfidence,
            mlFiltered
        };

    } catch (error) {
        console.error('Error analyzing options signal:', error.message);
        return { signal: 'HOLD', reason: error.message };
    }
}

async function buyOption(optionSymbol, qty, entryPrice) {
    try {
        const order = await alpaca.createOrder({
            symbol: optionSymbol,
            qty: qty,
            side: 'buy',
            type: 'market',
            time_in_force: 'day'
        });

        // Track for P/L monitoring
        optionPositions.push({
            symbol: optionSymbol,
            qty,
            entryPrice,
            entryTime: new Date().toISOString(),
            orderId: order.id
        });

        const trade = {
            type: 'BUY',
            symbol: optionSymbol,
            qty,
            price: entryPrice,
            total: qty * entryPrice * 100, // Options are 100 shares per contract
            timestamp: new Date().toISOString(),
            isOption: true
        };
        tradeHistory.unshift(trade);
        io.emit('trade', trade);

        await sendAlert(
            '📈 OPTION BUY',
            `Bought ${qty} contract(s) of ${optionSymbol}\n@ $${entryPrice.toFixed(2)} per contract\nTotal: $${(qty * entryPrice * 100).toFixed(2)}`
        );

        return order;

    } catch (error) {
        console.error('Error buying option:', error.message);
        await sendAlert('❌ OPTION BUY FAILED', error.message);
        return null;
    }
}

async function sellOption(optionSymbol, qty, exitPrice, reason = '') {
    try {
        // Use limit order at current price - market orders fail on illiquid options
        const limitPrice = Math.max(0.01, exitPrice);
        const order = await alpaca.createOrder({
            symbol: optionSymbol,
            qty: qty,
            side: 'sell',
            type: 'limit',
            limit_price: limitPrice,
            time_in_force: 'day'
        });
        console.log(`Limit sell order placed at $${limitPrice}`);

        // Find entry for P/L calc
        const entry = optionPositions.find(p => p.symbol === optionSymbol);
        const pl = entry ? (exitPrice - entry.entryPrice) * qty * 100 : 0;

        // Remove from tracking
        optionPositions = optionPositions.filter(p => p.symbol !== optionSymbol);

        const trade = {
            type: 'SELL',
            symbol: optionSymbol,
            qty,
            price: exitPrice,
            total: qty * exitPrice * 100,
            pl,
            reason,
            timestamp: new Date().toISOString(),
            isOption: true
        };
        tradeHistory.unshift(trade);
        io.emit('trade', trade);

        // Record trade in risk manager for tracking
        const account = await getAccount();
        const accountBalance = account ? parseFloat(account.portfolio_value) : null;

        if (riskManager) {
            riskManager.recordTrade({
                symbol: optionSymbol,
                pnl: pl,
                accountBalance,
                reason
            });
        }

        // Record trade in analytics engine for comprehensive tracking
        if (analyticsEngine) {
            analyticsEngine.recordTrade({
                symbol: optionSymbol,
                type: 'SELL',
                direction: optionSymbol.includes('C') ? 'CALL' : 'PUT',
                entryPrice: entry?.entryPrice || 0,
                exitPrice: exitPrice,
                quantity: qty,
                pnl: pl,
                reason,
                entryTime: entry?.entryTime,
                exitTime: new Date().toISOString(),
                accountBalance,
                marketRegime: riskManager?.marketRegime || 'NORMAL',
                mlConfidence: entry?.mlConfidence || null
            });

            // Record equity point
            if (accountBalance) {
                analyticsEngine.recordEquityPoint(accountBalance);
            }
        }

        const emoji = pl >= 0 ? '💰' : '🛑';
        await sendAlert(
            `${emoji} OPTION SOLD (${reason})`,
            `Sold ${qty} contract(s) of ${optionSymbol}\n@ $${exitPrice.toFixed(2)}\nP/L: ${pl >= 0 ? '+' : ''}$${pl.toFixed(2)}`
        );

        return order;

    } catch (error) {
        console.error('Error selling option:', error.message);
        return null;
    }
}

async function checkOptionStopLossAndTakeProfit() {
    const positions = await getPositions();

    for (const pos of positions) {
        // Check if it's an option (symbol format like SPY250115C00600000)
        if (pos.symbol.length > 10 && (pos.symbol.includes('C') || pos.symbol.includes('P'))) {
            const plPercent = parseFloat(pos.unrealized_plpc);
            const plDollars = parseFloat(pos.unrealized_pl);

            console.log(`📊 ${pos.symbol}: ${(plPercent * 100).toFixed(1)}% ($${plDollars.toFixed(2)})`);

            // Take profit at 20%
            if (plPercent >= CONFIG.takeProfitPercent) {
                console.log(`💰 TAKE PROFIT triggered for ${pos.symbol}`);
                const price = parseFloat(pos.current_price);
                await sellOption(pos.symbol, parseInt(pos.qty), price, 'Take Profit +20%');
            }
            // Stop loss at 50%
            else if (plPercent <= -CONFIG.stopLossPercent) {
                console.log(`🛑 STOP LOSS triggered for ${pos.symbol}`);
                const price = parseFloat(pos.current_price);
                await sellOption(pos.symbol, parseInt(pos.qty), price, 'Stop Loss -50%');
            }
        }
    }
}

// === MAIN OPTIONS TRADING CYCLE ===

async function runOptionsTradingCycle() {
    if (!CONFIG.isRunning) return;

    const market = await isMarketOpen();
    if (!market.isOpen) {
        return;
    }

    const window = isInTradingWindow();
    if (!window.inWindow) {
        console.log('⏸️  Outside trading window, monitoring positions only...');
        // Still check stop loss / take profit
        await checkOptionStopLossAndTakeProfit();
        return;
    }

    console.log(`\n🔄 Options Trading Cycle [${window.window}] - ${new Date().toLocaleTimeString()}`);

    const account = await getAccount();
    const positions = await getPositions();

    // === RISK MANAGER INTEGRATION ===
    if (riskManager && account) {
        const accountBalance = parseFloat(account.portfolio_value);

        // Initialize daily tracking if not done
        if (!riskManager.dailyStartingBalance) {
            riskManager.initializeDay(accountBalance);
        }

        // Update VIX/market regime
        const vix = await getVixPrice();
        const regime = riskManager.updateMarketRegime(vix);
        if (regime !== 'NORMAL') {
            console.log(`📊 Market Regime: ${regime} (VIX: ${vix.toFixed(1)})`);
        }

        // Check circuit breakers
        const canTradeResult = riskManager.canTrade(accountBalance);
        if (!canTradeResult.allowed) {
            console.log(`🛑 CIRCUIT BREAKER: ${canTradeResult.reason}`);
            await sendAlert('🛑 Circuit Breaker Triggered', canTradeResult.reason);
            // Still check stop loss / take profit on existing positions
            await checkOptionStopLossAndTakeProfit();
            return;
        }
    }

    // Check stop loss / take profit on existing positions
    await checkOptionStopLossAndTakeProfit();

    // Count option positions
    const optionPositionCount = positions.filter(p =>
        p.symbol.length > 10 && (p.symbol.includes('C') || p.symbol.includes('P'))
    ).length;

    // Look for new trades if we have room
    if (optionPositionCount >= CONFIG.maxTotalPositions) {
        console.log('📊 Max positions reached, monitoring only');
        return;
    }

    const buyingPower = parseFloat(account.buying_power);
    if (buyingPower < CONFIG.tradingAmount) {
        console.log('💸 Insufficient buying power');
        return;
    }

    // Check if we already have option positions (don't stack)
    const currentOptionSymbols = positions
        .filter(p => p.symbol.length > 10)
        .map(p => p.symbol);

    if (currentOptionSymbols.length > 0) {
        console.log(`📊 Already holding: ${currentOptionSymbols.join(', ')} - waiting for exit`);
        return;
    }

    // Analyze each underlying for signals
    for (const underlying of CONFIG.optionsSymbols) {
        const analysis = await analyzeOptionsSignal(underlying);
        console.log(`📈 ${underlying}: ${analysis.signal} - ${analysis.reasons?.join(', ') || 'No signal'}`);

        if (analysis.signal === 'BUY_CALL' || analysis.signal === 'BUY_PUT') {
            // Get 0DTE options
            const options = await get0DTEOptions(underlying);
            if (options.length === 0) {
                console.log(`No 0DTE options available for ${underlying}`);
                continue;
            }

            // Find affordable option - try multiple strikes
            const targetType = analysis.signal === 'BUY_CALL' ? 'call' : 'put';
            const typeOptions = options.filter(o => o.type === targetType);

            if (typeOptions.length === 0) {
                console.log(`No ${targetType} options found`);
                continue;
            }

            // Sort by proximity to current price (ATM = best liquidity for 0DTE)
            const currentPrice = analysis.price;
            typeOptions.sort((a, b) => {
                const aDiff = Math.abs(parseFloat(a.strike_price) - currentPrice);
                const bDiff = Math.abs(parseFloat(b.strike_price) - currentPrice);
                return aDiff - bDiff;
            });

            // Try each option - require good liquidity for 0DTE
            let targetOption = null;
            let quote = null;
            let contractPrice = 0;
            const MIN_BID = 0.05; // Minimum $0.05 bid for liquidity
            const MAX_SPREAD_PCT = 0.50; // Max 50% bid-ask spread

            for (const opt of typeOptions) {
                quote = await getOptionQuote(opt.symbol);
                if (!quote || !quote.ask || !quote.bid) continue;

                // Check liquidity requirements
                const spread = (quote.ask - quote.bid) / quote.ask;
                const affordable = quote.ask * 100 <= CONFIG.tradingAmount;
                const hasLiquidity = quote.bid >= MIN_BID;
                const tightSpread = spread <= MAX_SPREAD_PCT;

                if (affordable && hasLiquidity && tightSpread) {
                    targetOption = opt;
                    contractPrice = quote.ask;
                    console.log(`Found tradeable option: ${opt.symbol} strike=$${opt.strike_price} bid=$${quote.bid} ask=$${quote.ask} spread=${(spread*100).toFixed(0)}%`);
                    break;
                } else if (quote.bid < MIN_BID) {
                    console.log(`Skipping ${opt.symbol} - bid too low ($${quote.bid})`);
                }
            }

            if (!targetOption) {
                console.log(`No affordable ${targetType} options for ${underlying}`);
                continue;
            }

            // Calculate position size using risk manager
            const contractCost = contractPrice * 100;
            let tradingAmount = CONFIG.tradingAmount;

            if (riskManager && account) {
                const accountBalance = parseFloat(account.portfolio_value);
                // Get ATR percent for volatility adjustment (using momentum as proxy)
                const atrPercent = Math.abs(analysis.momentum || 1);
                const sizeResult = riskManager.calculatePositionSize(accountBalance, atrPercent);
                tradingAmount = sizeResult.size;

                if (sizeResult.regime !== 'NORMAL') {
                    console.log(`📊 Position size adjusted: $${tradingAmount} (${sizeResult.regime})`);
                }
            }

            const maxContracts = Math.min(
                CONFIG.maxContractsPerTrade,
                Math.floor(tradingAmount / contractCost)
            );

            if (maxContracts < 1) {
                console.log(`Contract too expensive: $${contractCost.toFixed(2)}`);
                continue;
            }

            // Claude AI veto check (if enabled)
            if (CONFIG.claudeVetoEnabled && claudeAnalyst && claudeAnalyst.isReady()) {
                const vix = riskManager ? riskManager.currentVix : 18;
                const regime = riskManager ? riskManager.marketRegime : 'NORMAL';
                const vetoResult = await claudeAnalyst.shouldVetoTrade({
                    symbol: underlying,
                    direction: analysis.signal.includes('CALL') ? 'CALL' : 'PUT',
                    price: analysis.price,
                    momentum: analysis.momentum,
                    vix,
                    regime,
                    mlConfidence: analysis.mlConfidence
                });

                if (vetoResult.veto) {
                    console.log(`🤖 CLAUDE VETO: ${vetoResult.reason}`);
                    continue;
                }
            }

            console.log(`🎯 Buying ${maxContracts} ${targetOption.symbol} @ $${contractPrice.toFixed(2)}`);
            await buyOption(targetOption.symbol, maxContracts, contractPrice);

            // Only one trade per cycle
            break;
        }
    }

    // Emit updated data
    await emitDashboardData();

    // Run strategy simulations
    await runStrategySimulations();
}

// === STRATEGY SIMULATION ENGINE ===

async function runStrategySimulations() {
    if (!strategyManager) return;

    const activeStrategies = strategyManager.getActiveStrategies();
    if (activeStrategies.length === 0) return;

    const market = await isMarketOpen();
    if (!market.isOpen) return;

    const window = isInTradingWindow();
    if (!window.inWindow) {
        // Still check exits for open positions
        await checkStrategyExits();
        return;
    }

    console.log(`\n🎯 Running ${activeStrategies.length} strategy simulations...`);

    for (const strategy of activeStrategies) {
        try {
            await runSingleStrategy(strategy);
        } catch (e) {
            console.error(`Strategy ${strategy.name} error:`, e.message);
        }
    }

    // Emit updated strategies data
    io.emit('strategies', strategyManager.getDashboardData());
}

async function runSingleStrategy(strategy) {
    // Check if strategy has buying power
    if (strategy.currentBalance < strategy.settings.tradingAmount) {
        return; // Not enough balance
    }

    // Check if strategy already has max positions
    if (strategy.positions.length >= strategy.settings.maxPositions) {
        return;
    }

    // Analyze each symbol in strategy's watchlist
    for (const underlying of strategy.settings.symbols) {
        const analysis = await analyzeOptionsSignal(underlying);

        // Check if signal matches strategy's option type preference
        let shouldTrade = false;
        let optionType = null;

        if (analysis.signal === 'BUY_CALL') {
            if (strategy.settings.optionType === 'call' || strategy.settings.optionType === 'both') {
                shouldTrade = true;
                optionType = 'call';
            }
        } else if (analysis.signal === 'BUY_PUT') {
            if (strategy.settings.optionType === 'put' || strategy.settings.optionType === 'both') {
                shouldTrade = true;
                optionType = 'put';
            }
        }

        if (!shouldTrade) continue;

        // Get available options
        const options = await get0DTEOptions(underlying);
        if (options.length === 0) continue;

        // Find suitable option
        const targetType = optionType === 'call' ? 'call' : 'put';
        const typeOptions = options.filter(o => o.type === targetType);
        if (typeOptions.length === 0) continue;

        // Get quote for best option
        let targetOption = null;
        let quote = null;

        for (const opt of typeOptions.slice(0, 5)) {
            quote = await getOptionQuote(opt.symbol);
            if (quote && quote.ask && quote.bid >= 0.05) {
                const spread = (quote.ask - quote.bid) / quote.ask;
                if (spread <= 0.50 && quote.ask * 100 <= strategy.settings.tradingAmount) {
                    targetOption = opt;
                    break;
                }
            }
        }

        if (!targetOption || !quote) continue;

        // Calculate position size for this strategy
        const contractCost = quote.ask * 100;
        const qty = Math.min(2, Math.floor(strategy.settings.tradingAmount / contractCost));
        if (qty < 1) continue;

        // Open virtual position
        strategyManager.openPosition(strategy.id, {
            symbol: targetOption.symbol,
            underlying: underlying,
            type: optionType,
            strike: parseFloat(targetOption.strike_price),
            qty: qty,
            entryPrice: quote.ask
        });

        console.log(`📊 [${strategy.name}] Virtual BUY: ${qty}x ${targetOption.symbol} @ $${quote.ask}`);

        // Only one trade per strategy per cycle
        break;
    }
}

async function checkStrategyExits() {
    if (!strategyManager) return;

    const strategies = strategyManager.getAllStrategies();

    for (const strategy of strategies) {
        for (const pos of strategy.positions) {
            try {
                const quote = await getOptionQuote(pos.symbol);
                if (!quote) continue;

                const currentPrice = quote.bid || quote.mid;
                const exitCheck = strategyManager.checkExits(strategy.id, pos.symbol, currentPrice);

                if (exitCheck && exitCheck.action === 'close') {
                    strategyManager.closePosition(strategy.id, pos.id, exitCheck.price, exitCheck.reason);
                }
            } catch (e) {
                console.error(`Error checking exit for ${pos.symbol}:`, e.message);
            }
        }
    }
}

// === LEGACY STOCK TRADING (keep for backwards compatibility) ===

async function executeBuy(symbol, amount) {
    try {
        const price = await getLatestPrice(symbol);
        if (!price) return null;

        const qty = Math.floor(amount / price);
        if (qty < 1) return null;

        const order = await alpaca.createOrder({
            symbol, qty, side: 'buy', type: 'market', time_in_force: 'day'
        });

        const trade = {
            type: 'BUY',
            symbol,
            qty,
            price,
            total: qty * price,
            timestamp: new Date().toISOString()
        };
        tradeHistory.unshift(trade);
        io.emit('trade', trade);

        await sendAlert('📈 BUY ORDER EXECUTED', `Bought ${qty} shares of ${symbol} @ $${price.toFixed(2)}\nTotal: $${(qty * price).toFixed(2)}`);

        return order;
    } catch (error) {
        console.error(`Error buying ${symbol}:`, error.message);
        return null;
    }
}

async function executeSell(symbol, qty, reason = '') {
    try {
        const price = await getLatestPrice(symbol);

        const order = await alpaca.createOrder({
            symbol, qty, side: 'sell', type: 'market', time_in_force: 'day'
        });

        const trade = {
            type: 'SELL',
            symbol,
            qty,
            price,
            total: qty * price,
            reason,
            timestamp: new Date().toISOString()
        };
        tradeHistory.unshift(trade);
        io.emit('trade', trade);

        await sendAlert(`📉 SELL ORDER EXECUTED${reason ? ` (${reason})` : ''}`, `Sold ${qty} shares of ${symbol}${price ? ` @ ~$${price.toFixed(2)}` : ''}`);

        return order;
    } catch (error) {
        console.error(`Error selling ${symbol}:`, error.message);
        return null;
    }
}

// === DASHBOARD DATA ===

async function emitDashboardData() {
    const account = await getAccount();
    const positions = await getPositions();
    const market = await isMarketOpen();
    const window = isInTradingWindow();

    // Get risk manager data if available
    let riskData = null;
    if (riskManager) {
        riskData = riskManager.getDashboardData();
    }

    io.emit('dashboard', {
        account: account ? {
            cash: parseFloat(account.cash),
            portfolioValue: parseFloat(account.portfolio_value),
            buyingPower: parseFloat(account.buying_power),
            status: account.status
        } : null,
        positions: positions.map(p => ({
            symbol: p.symbol,
            qty: parseInt(p.qty),
            avgPrice: parseFloat(p.avg_entry_price),
            currentPrice: parseFloat(p.current_price),
            marketValue: parseFloat(p.market_value),
            pl: parseFloat(p.unrealized_pl),
            plPercent: parseFloat(p.unrealized_plpc) * 100,
            isOption: p.symbol.length > 10
        })),
        market,
        tradingWindow: window,
        config: CONFIG,
        tradeHistory: tradeHistory.slice(0, 20),
        alerts: alerts.slice(0, 20),
        isRunning: CONFIG.isRunning,
        riskManager: riskData,
        claudeAnalysis: latestClaudeAnalysis,
        claudeStatus: claudeAnalyst ? claudeAnalyst.getStatus() : null,
        analytics: analyticsEngine ? analyticsEngine.getDashboardData() : null,
        strategies: strategyManager ? strategyManager.getDashboardData() : null
    });
}

// === API ROUTES ===

app.get('/api/dashboard', async (req, res) => {
    const account = await getAccount();
    const positions = await getPositions();
    const market = await isMarketOpen();
    const window = isInTradingWindow();

    res.json({
        account: account ? {
            cash: parseFloat(account.cash),
            portfolioValue: parseFloat(account.portfolio_value),
            buyingPower: parseFloat(account.buying_power)
        } : null,
        positions,
        market,
        tradingWindow: window,
        config: CONFIG,
        tradeHistory,
        alerts,
        isRunning: CONFIG.isRunning
    });
});

app.post('/api/config', (req, res) => {
    CONFIG = { ...CONFIG, ...req.body };
    io.emit('config', CONFIG);
    res.json({ success: true, config: CONFIG });
});

// === SETTINGS API ===

app.get('/api/settings', (req, res) => {
    res.json({
        watchlist: CONFIG.optionsSymbols,
        tradingAmount: CONFIG.tradingAmount,
        takeProfitPercent: CONFIG.takeProfitPercent,
        stopLossPercent: CONFIG.stopLossPercent,
        isRunning: CONFIG.isRunning
    });
});

app.post('/api/settings/watchlist', (req, res) => {
    const { symbols } = req.body;
    if (Array.isArray(symbols)) {
        CONFIG.optionsSymbols = symbols.filter(s => s && typeof s === 'string').map(s => s.toUpperCase());
        io.emit('config', CONFIG);
        console.log(`📋 Watchlist updated: ${CONFIG.optionsSymbols.join(', ')}`);
        res.json({ success: true, watchlist: CONFIG.optionsSymbols });
    } else {
        res.status(400).json({ error: 'symbols must be an array' });
    }
});

app.post('/api/settings/watchlist/add', (req, res) => {
    const { symbol } = req.body;
    if (symbol && typeof symbol === 'string') {
        const sym = symbol.toUpperCase();
        if (!CONFIG.optionsSymbols.includes(sym)) {
            CONFIG.optionsSymbols.push(sym);
            io.emit('config', CONFIG);
            console.log(`➕ Added ${sym} to watchlist`);
        }
        res.json({ success: true, watchlist: CONFIG.optionsSymbols });
    } else {
        res.status(400).json({ error: 'symbol is required' });
    }
});

app.post('/api/settings/watchlist/remove', (req, res) => {
    const { symbol } = req.body;
    if (symbol && typeof symbol === 'string') {
        const sym = symbol.toUpperCase();
        CONFIG.optionsSymbols = CONFIG.optionsSymbols.filter(s => s !== sym);
        io.emit('config', CONFIG);
        console.log(`➖ Removed ${sym} from watchlist`);
        res.json({ success: true, watchlist: CONFIG.optionsSymbols });
    } else {
        res.status(400).json({ error: 'symbol is required' });
    }
});

app.post('/api/settings/trading', (req, res) => {
    const { tradingAmount, takeProfitPercent, stopLossPercent } = req.body;

    if (tradingAmount !== undefined) {
        CONFIG.tradingAmount = Math.max(10, Math.min(10000, parseFloat(tradingAmount)));
    }
    if (takeProfitPercent !== undefined) {
        CONFIG.takeProfitPercent = Math.max(0.05, Math.min(2, parseFloat(takeProfitPercent) / 100));
    }
    if (stopLossPercent !== undefined) {
        CONFIG.stopLossPercent = Math.max(0.1, Math.min(1, parseFloat(stopLossPercent) / 100));
    }

    io.emit('config', CONFIG);
    console.log(`⚙️ Settings updated - Amount: $${CONFIG.tradingAmount}, TP: ${CONFIG.takeProfitPercent * 100}%, SL: ${CONFIG.stopLossPercent * 100}%`);

    res.json({
        success: true,
        tradingAmount: CONFIG.tradingAmount,
        takeProfitPercent: CONFIG.takeProfitPercent * 100,
        stopLossPercent: CONFIG.stopLossPercent * 100
    });
});

app.post('/api/start', (req, res) => {
    CONFIG.isRunning = true;
    io.emit('status', { isRunning: true });
    res.json({ success: true, message: 'Bot started' });
});

app.post('/api/stop', (req, res) => {
    CONFIG.isRunning = false;
    io.emit('status', { isRunning: false });
    res.json({ success: true, message: 'Bot stopped' });
});

app.post('/api/buy', async (req, res) => {
    const { symbol, amount } = req.body;
    const order = await executeBuy(symbol, amount || CONFIG.tradingAmount);
    res.json({ success: !!order, order });
});

app.post('/api/sell', async (req, res) => {
    const { symbol, qty } = req.body;
    const order = await executeSell(symbol, qty, 'Manual');
    res.json({ success: !!order, order });
});

app.get('/api/options/:symbol', async (req, res) => {
    const options = await get0DTEOptions(req.params.symbol);
    res.json(options);
});

app.get('/api/analyze-options/:symbol', async (req, res) => {
    const analysis = await analyzeOptionsSignal(req.params.symbol);
    res.json(analysis);
});

// === RISK MANAGEMENT API ROUTES ===

app.get('/api/risk', (req, res) => {
    if (!riskManager) {
        return res.json({ error: 'Risk manager not available' });
    }
    res.json(riskManager.getDashboardData());
});

app.post('/api/risk/pause', (req, res) => {
    if (!riskManager) {
        return res.json({ error: 'Risk manager not available' });
    }
    const { reason } = req.body;
    riskManager.pauseTrading(reason || 'Manual pause from dashboard');
    io.emit('riskUpdate', riskManager.getDashboardData());
    res.json({ success: true, message: 'Trading paused' });
});

app.post('/api/risk/resume', (req, res) => {
    if (!riskManager) {
        return res.json({ error: 'Risk manager not available' });
    }
    riskManager.resumeTrading();
    io.emit('riskUpdate', riskManager.getDashboardData());
    res.json({ success: true, message: 'Trading resumed' });
});

app.post('/api/risk/config', (req, res) => {
    if (!riskManager) {
        return res.json({ error: 'Risk manager not available' });
    }
    // Update risk manager config
    const allowedFields = [
        'dailyLossLimit', 'maxConsecutiveLosses', 'maxDrawdown',
        'positionTimeoutMinutes', 'useTrailingStop', 'trailingStopPercent',
        'breakEvenAfterProfit', 'basePositionSize', 'useKellyCriterion'
    ];
    for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
            riskManager[field] = req.body[field];
        }
    }
    io.emit('riskUpdate', riskManager.getDashboardData());
    res.json({ success: true, config: riskManager.getDashboardData() });
});

app.get('/api/vix', async (req, res) => {
    const vix = await getVixPrice();
    const regime = riskManager ? riskManager.updateMarketRegime(vix) : 'UNKNOWN';
    res.json({ vix, regime });
});

// === CLAUDE AI API ROUTES ===

app.get('/api/claude/status', (req, res) => {
    if (!claudeAnalyst) {
        return res.json({ error: 'Claude analyst not available' });
    }
    res.json(claudeAnalyst.getStatus());
});

app.get('/api/claude/analysis', (req, res) => {
    res.json({
        analysis: latestClaudeAnalysis,
        timestamp: latestClaudeAnalysis?.timestamp || null
    });
});

app.post('/api/claude/analyze', async (req, res) => {
    if (!claudeAnalyst || !claudeAnalyst.isReady()) {
        return res.json({ error: 'Claude analyst not configured - add ANTHROPIC_API_KEY to .env' });
    }

    const { symbol } = req.body;
    const targetSymbol = symbol || 'SPY';

    try {
        const price = await getLatestPrice(targetSymbol);
        const vix = await getVixPrice();
        const positions = await getPositions();

        // Get momentum data
        const bars = await alpaca.getBarsV2(targetSymbol, { timeframe: '1Min', limit: 20 });
        const barArray = [];
        for await (const bar of bars) {
            barArray.push(bar);
        }
        const closes = barArray.map(b => b.ClosePrice || b.c);
        const momentum = closes.length >= 2 ?
            ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100 : 0;

        const analysis = await claudeAnalyst.analyzeMarket({
            symbol: targetSymbol,
            price,
            momentum,
            vix,
            regime: riskManager?.marketRegime || 'NORMAL',
            positions: positions.map(p => ({
                symbol: p.symbol,
                qty: parseInt(p.qty),
                avgPrice: parseFloat(p.avg_entry_price),
                plPercent: parseFloat(p.unrealized_plpc) * 100
            })),
            dailyPnL: riskManager?.dailyPnL || 0
        });

        latestClaudeAnalysis = analysis;
        io.emit('claudeAnalysis', analysis);

        res.json(analysis);
    } catch (error) {
        res.json({ error: error.message });
    }
});

app.post('/api/claude/quick-sentiment', async (req, res) => {
    if (!claudeAnalyst || !claudeAnalyst.isReady()) {
        return res.json({ error: 'Claude analyst not configured' });
    }

    const { symbol } = req.body;
    const targetSymbol = symbol || 'SPY';

    try {
        const price = await getLatestPrice(targetSymbol);
        const bars = await alpaca.getBarsV2(targetSymbol, { timeframe: '1Min', limit: 10 });
        const barArray = [];
        for await (const bar of bars) {
            barArray.push(bar);
        }
        const closes = barArray.map(b => b.ClosePrice || b.c);
        const momentum = closes.length >= 2 ?
            ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100 : 0;

        const sentiment = await claudeAnalyst.quickSentimentCheck(targetSymbol, price, momentum);
        res.json(sentiment);
    } catch (error) {
        res.json({ error: error.message });
    }
});

// === AI CHAT ASSISTANT ===

// Store chat history in memory (per session)
const chatHistory = [];

app.post('/api/chat', async (req, res) => {
    const { message, history } = req.body;

    if (!message) {
        return res.status(400).json({ error: 'Message is required' });
    }

    try {
        // Get current context
        const account = await getAccount();
        const positions = await getPositions();

        // Get recent trades and daily stats from analytics
        let recentTrades = [];
        let dailyStats = null;
        if (analyticsEngine) {
            recentTrades = analyticsEngine.getTradeJournal({ limit: 10 });
            const today = new Date().toISOString().split('T')[0];
            const allStats = analyticsEngine.dailyStats || {};
            dailyStats = allStats[today] || { trades: 0, wins: 0, losses: 0, totalPnL: 0 };
        }

        // Build context
        const context = {
            account: account ? {
                portfolioValue: parseFloat(account.portfolio_value),
                cash: parseFloat(account.cash),
                buyingPower: parseFloat(account.buying_power)
            } : null,
            positions: positions,
            recentTrades: recentTrades,
            config: CONFIG,
            dailyStats: dailyStats
        };

        // Get response from Claude
        const result = await claudeAnalyst.chat(message, context, history || chatHistory);

        // Execute command if present
        let cmd = null;
        let commandResult = null;

        if (result.command) {
            cmd = result.command;

            switch (cmd.action) {
                case 'start':
                    CONFIG.isRunning = true;
                    io.emit('status', { isRunning: true });
                    commandResult = 'Bot started';
                    break;
                case 'stop':
                    CONFIG.isRunning = false;
                    io.emit('status', { isRunning: false });
                    commandResult = 'Bot stopped';
                    break;
                case 'setTakeProfit':
                    if (cmd.params?.percent) {
                        CONFIG.takeProfitPercent = cmd.params.percent / 100;
                        io.emit('config', CONFIG);
                        commandResult = `Take profit set to ${cmd.params.percent}%`;
                    }
                    break;
                case 'setStopLoss':
                    if (cmd.params?.percent) {
                        CONFIG.stopLossPercent = cmd.params.percent / 100;
                        io.emit('config', CONFIG);
                        commandResult = `Stop loss set to ${cmd.params.percent}%`;
                    }
                    break;
                case 'setTradeSize':
                    if (cmd.params?.amount) {
                        CONFIG.tradingAmount = cmd.params.amount;
                        io.emit('config', CONFIG);
                        commandResult = `Trade size set to $${cmd.params.amount}`;
                    }
                    break;
                case 'addToWatchlist':
                    if (cmd.params?.symbol) {
                        const sym = cmd.params.symbol.toUpperCase();
                        if (!CONFIG.optionsSymbols.includes(sym)) {
                            CONFIG.optionsSymbols.push(sym);
                            io.emit('config', CONFIG);
                            commandResult = `Added ${sym} to watchlist`;
                        } else {
                            commandResult = `${sym} is already in watchlist`;
                        }
                    }
                    break;
                case 'removeFromWatchlist':
                    if (cmd.params?.symbol) {
                        const sym = cmd.params.symbol.toUpperCase();
                        if (CONFIG.optionsSymbols.includes(sym)) {
                            CONFIG.optionsSymbols = CONFIG.optionsSymbols.filter(s => s !== sym);
                            io.emit('config', CONFIG);
                            commandResult = `Removed ${sym} from watchlist`;
                        } else {
                            commandResult = `${sym} is not in watchlist`;
                        }
                    }
                    break;
                case 'setWatchlist':
                    if (cmd.params?.symbols && Array.isArray(cmd.params.symbols)) {
                        CONFIG.optionsSymbols = cmd.params.symbols.map(s => s.toUpperCase());
                        io.emit('config', CONFIG);
                        commandResult = `Watchlist set to: ${CONFIG.optionsSymbols.join(', ')}`;
                    }
                    break;
                case 'showStrategyRankings':
                case 'getStrategyRankings':
                case 'strategyRankings':
                    if (strategyManager) {
                        const data = strategyManager.getDashboardData();
                        if (data.strategies.length > 0) {
                            const rankings = data.strategies.map((s, i) => {
                                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`;
                                const pnlSign = s.totalPnL >= 0 ? '+' : '';
                                return `${medal} **${s.name}**: $${s.currentBalance.toFixed(2)} (${pnlSign}$${s.totalPnL.toFixed(2)}, ${s.stats.winRate.toFixed(0)}% win rate)`;
                            }).join('\n');
                            commandResult = `Strategy Rankings:\n${rankings}`;
                        }
                    }
                    break;
                case 'pauseStrategy':
                    if (strategyManager && cmd.params?.name) {
                        const strategies = strategyManager.getAllStrategies();
                        const strategy = strategies.find(s => s.name.toLowerCase().includes(cmd.params.name.toLowerCase()));
                        if (strategy && strategy.isActive) {
                            strategyManager.updateStrategy(strategy.id, { isActive: false });
                            io.emit('strategies', strategyManager.getDashboardData());
                            commandResult = `Paused ${strategy.name} strategy`;
                        }
                    }
                    break;
                case 'resumeStrategy':
                    if (strategyManager && cmd.params?.name) {
                        const strategies = strategyManager.getAllStrategies();
                        const strategy = strategies.find(s => s.name.toLowerCase().includes(cmd.params.name.toLowerCase()));
                        if (strategy && !strategy.isActive) {
                            strategyManager.updateStrategy(strategy.id, { isActive: true });
                            io.emit('strategies', strategyManager.getDashboardData());
                            commandResult = `Resumed ${strategy.name} strategy`;
                        }
                    }
                    break;
                case 'resetStrategy':
                    if (strategyManager && cmd.params?.name) {
                        const strategies = strategyManager.getAllStrategies();
                        const strategy = strategies.find(s => s.name.toLowerCase().includes(cmd.params.name.toLowerCase()));
                        if (strategy) {
                            strategyManager.resetStrategy(strategy.id);
                            io.emit('strategies', strategyManager.getDashboardData());
                            commandResult = `Reset ${strategy.name} strategy to $500`;
                        }
                    }
                    break;
            }

            if (commandResult) {
                console.log(`🤖 AI executed command: ${commandResult}`);
            }
        }

        // For display commands, include the result in the response
        let finalResponse = result.response;
        const isRankingsCommand = cmd && ['showStrategyRankings', 'getStrategyRankings', 'strategyRankings'].includes(cmd.action);
        if (commandResult && isRankingsCommand) {
            finalResponse = `Here are the current strategy rankings:\n\n${commandResult.replace('Strategy Rankings:\n', '')}`;
        }

        // Store in history
        chatHistory.push({ role: 'user', content: message });
        chatHistory.push({ role: 'assistant', content: finalResponse });

        // Keep only last 20 messages
        while (chatHistory.length > 20) {
            chatHistory.shift();
        }

        res.json({
            response: finalResponse,
            commandExecuted: result.command ? result.command.action : null,
            commandResult: commandResult || null,
            timestamp: result.timestamp
        });

    } catch (error) {
        console.error('Chat error:', error);
        res.status(500).json({ error: error.message });
    }
});

app.get('/api/chat/history', (req, res) => {
    res.json(chatHistory);
});

app.delete('/api/chat/history', (req, res) => {
    chatHistory.length = 0;
    res.json({ success: true, message: 'Chat history cleared' });
});

// === ANALYTICS API ROUTES ===

app.get('/api/analytics', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    res.json(analyticsEngine.getDashboardData());
});

app.get('/api/analytics/metrics', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    const period = req.query.period || 'all';
    res.json(analyticsEngine.getMetricsForPeriod(period));
});

app.get('/api/analytics/journal', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    const options = {
        startDate: req.query.startDate,
        endDate: req.query.endDate,
        symbol: req.query.symbol,
        result: req.query.result,
        sort: req.query.sort,
        limit: req.query.limit ? parseInt(req.query.limit) : 100
    };
    res.json(analyticsEngine.getTradeJournal(options));
});

app.get('/api/analytics/daily', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    const days = req.query.days ? parseInt(req.query.days) : 30;
    res.json(analyticsEngine.getDailyPerformance(days));
});

app.get('/api/analytics/equity-curve', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    res.json(analyticsEngine.getEquityCurve());
});

app.get('/api/analytics/session', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }
    res.json(analyticsEngine.getSessionStats());
});

app.get('/api/analytics/export/:format', (req, res) => {
    if (!analyticsEngine) {
        return res.json({ error: 'Analytics engine not available' });
    }

    const format = req.params.format || 'csv';
    if (!['csv', 'json'].includes(format)) {
        return res.json({ error: 'Invalid format. Use csv or json.' });
    }

    try {
        const filePath = analyticsEngine.saveExport(format);
        res.json({ success: true, filePath, message: `Exported to ${filePath}` });
    } catch (error) {
        res.json({ error: error.message });
    }
});

app.get('/api/analytics/download/:format', (req, res) => {
    if (!analyticsEngine) {
        return res.status(500).json({ error: 'Analytics engine not available' });
    }

    const format = req.params.format || 'csv';
    const filename = `trades_export_${new Date().toISOString().split('T')[0]}`;

    if (format === 'csv') {
        res.setHeader('Content-Type', 'text/csv');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}.csv"`);
        res.send(analyticsEngine.exportToCSV());
    } else if (format === 'json') {
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}.json"`);
        res.send(analyticsEngine.exportToJSON());
    } else {
        res.status(400).json({ error: 'Invalid format' });
    }
});

// === ADVANCED STRATEGIES API ROUTES ===

app.get('/api/strategies/multi-timeframe/:symbol', async (req, res) => {
    if (!advancedStrategies) {
        return res.json({ error: 'Advanced strategies not available' });
    }

    try {
        const analysis = await advancedStrategies.analyzeMultiTimeframe(req.params.symbol);
        res.json(analysis);
    } catch (error) {
        res.json({ error: error.message });
    }
});

app.get('/api/strategies/ensemble/:symbol', async (req, res) => {
    if (!advancedStrategies) {
        return res.json({ error: 'Advanced strategies not available' });
    }

    try {
        const analysis = await advancedStrategies.runEnsembleStrategies(req.params.symbol);
        res.json(analysis);
    } catch (error) {
        res.json({ error: error.message });
    }
});

app.get('/api/strategies/summary', async (req, res) => {
    if (!advancedStrategies) {
        return res.json({ error: 'Advanced strategies not available' });
    }

    try {
        const symbols = req.query.symbols ? req.query.symbols.split(',') : ['SPY', 'QQQ'];
        const summary = await advancedStrategies.getAnalysisSummary(symbols);
        res.json(summary);
    } catch (error) {
        res.json({ error: error.message });
    }
});

app.get('/api/strategies/full-analysis/:symbol', async (req, res) => {
    if (!advancedStrategies) {
        return res.json({ error: 'Advanced strategies not available' });
    }

    try {
        const symbol = req.params.symbol;

        // Get all analyses
        const [mtf, ensemble] = await Promise.all([
            advancedStrategies.analyzeMultiTimeframe(symbol),
            advancedStrategies.runEnsembleStrategies(symbol)
        ]);

        // Combine into comprehensive analysis
        const combined = {
            symbol,
            timestamp: new Date().toISOString(),
            multiTimeframe: mtf,
            ensemble: ensemble,
            finalRecommendation: determineRecommendation(mtf, ensemble),
            config: {
                useAdvancedStrategies: CONFIG.useAdvancedStrategies,
                requireConfluence: CONFIG.requireConfluence,
                minConfluenceScore: CONFIG.minConfluenceScore
            }
        };

        res.json(combined);
    } catch (error) {
        res.json({ error: error.message });
    }
});

// Helper function to determine final recommendation
function determineRecommendation(mtf, ensemble) {
    const mtfSignal = mtf.confluence.signal;
    const mtfScore = mtf.confluence.weightedScore;
    const ensembleSignal = ensemble.signal;
    const ensembleConf = ensemble.confidence;

    // Strong agreement = high confidence
    if ((mtfSignal.includes('BULLISH') && ensembleSignal === 'BUY') ||
        (mtfSignal.includes('BEARISH') && ensembleSignal === 'SELL')) {
        return {
            action: ensembleSignal === 'BUY' ? 'BUY_CALL' : 'BUY_PUT',
            confidence: 'HIGH',
            agreement: 'STRONG',
            reason: 'Multi-timeframe and ensemble strategies agree'
        };
    }

    // MTF strong signal takes precedence
    if (mtfSignal.includes('STRONG')) {
        return {
            action: mtfSignal.includes('BULLISH') ? 'BUY_CALL' : 'BUY_PUT',
            confidence: 'MEDIUM',
            agreement: 'PARTIAL',
            reason: 'Strong multi-timeframe confluence'
        };
    }

    // Ensemble with high confidence
    if (ensembleConf > 0.6 && ensembleSignal !== 'HOLD') {
        return {
            action: ensembleSignal === 'BUY' ? 'BUY_CALL' : 'BUY_PUT',
            confidence: 'MEDIUM',
            agreement: 'PARTIAL',
            reason: 'High ensemble strategy confidence'
        };
    }

    return {
        action: 'HOLD',
        confidence: 'LOW',
        agreement: 'NONE',
        reason: 'No clear signal from strategies'
    };
}

// === STRATEGY MANAGER API ROUTES ===

app.get('/api/strategies', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    res.json(strategyManager.getDashboardData());
});

app.get('/api/strategies/:id', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    const strategy = strategyManager.getStrategy(req.params.id);
    if (!strategy) {
        return res.status(404).json({ error: 'Strategy not found' });
    }
    res.json(strategy);
});

app.post('/api/strategies', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    try {
        const strategy = strategyManager.createStrategy(req.body);
        io.emit('strategies', strategyManager.getDashboardData());
        res.json({ success: true, strategy });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

app.put('/api/strategies/:id', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    try {
        const strategy = strategyManager.updateStrategy(req.params.id, req.body);
        io.emit('strategies', strategyManager.getDashboardData());
        res.json({ success: true, strategy });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

app.delete('/api/strategies/:id', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    try {
        strategyManager.deleteStrategy(req.params.id);
        io.emit('strategies', strategyManager.getDashboardData());
        res.json({ success: true });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

app.post('/api/strategies/:id/reset', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    try {
        const strategy = strategyManager.resetStrategy(req.params.id);
        io.emit('strategies', strategyManager.getDashboardData());
        res.json({ success: true, strategy });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

app.post('/api/strategies/:id/toggle', (req, res) => {
    if (!strategyManager) {
        return res.json({ error: 'Strategy manager not available' });
    }
    try {
        const strategy = strategyManager.getStrategy(req.params.id);
        if (!strategy) {
            return res.status(404).json({ error: 'Strategy not found' });
        }
        strategyManager.updateStrategy(req.params.id, { isActive: !strategy.isActive });
        io.emit('strategies', strategyManager.getDashboardData());
        res.json({ success: true, isActive: !strategy.isActive });
    } catch (e) {
        res.status(400).json({ error: e.message });
    }
});

// === SOCKET CONNECTIONS ===

io.on('connection', (socket) => {
    console.log('Dashboard connected');
    emitDashboardData();

    socket.on('disconnect', () => {
        console.log('Dashboard disconnected');
    });
});

// === MARKET OPEN SCHEDULER ===

let wasMarketOpen = false;

async function checkMarketAndAutoStart() {
    const market = await isMarketOpen();

    if (market.isOpen && !wasMarketOpen) {
        console.log('\n🔔 MARKET OPENED! Starting options bot automatically...');
        await sendAlert('🔔 MARKET OPENED', 'The market is now open. 0DTE Options Bot is starting!');

        CONFIG.isRunning = true;
        io.emit('status', { isRunning: true });

        // Run first cycle immediately
        if (CONFIG.tradingMode === 'options') {
            await runOptionsTradingCycle();
        }
    }

    wasMarketOpen = market.isOpen;

    if (!market.isOpen && market.nextOpen) {
        const nextOpen = new Date(market.nextOpen);
        const now = new Date();
        const diff = nextOpen - now;
        const hours = Math.floor(diff / (1000 * 60 * 60));
        const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        console.log(`⏰ Market opens in ${hours}h ${mins}m (${nextOpen.toLocaleTimeString()})`);
    }
}

// === START SERVER ===

let tradingInterval;
let marketCheckInterval;

server.listen(PORT, async () => {
    console.log('\n' + '='.repeat(50));
    console.log('🚀 0DTE OPTIONS SCALPING BOT');
    console.log('='.repeat(50));
    console.log(`Dashboard: http://localhost:${PORT}`);
    console.log(`Mode: ${CONFIG.tradingMode.toUpperCase()}`);
    console.log(`Symbols: ${CONFIG.optionsSymbols.join(', ')}`);
    console.log(`Take Profit: ${CONFIG.takeProfitPercent * 100}%`);
    console.log(`Stop Loss: ${CONFIG.stopLossPercent * 100}%`);
    console.log(`Trading Amount: $${CONFIG.tradingAmount}`);
    console.log(`Cycle: Every ${CONFIG.cycleIntervalMs / 1000} seconds`);
    console.log('='.repeat(50) + '\n');

    // Check market status
    await checkMarketAndAutoStart();

    // Check every minute for market open
    marketCheckInterval = setInterval(checkMarketAndAutoStart, 60 * 1000);

    // Run trading cycle based on config (1 minute for scalping)
    tradingInterval = setInterval(() => {
        if (CONFIG.tradingMode === 'options') {
            runOptionsTradingCycle();
        }
    }, CONFIG.cycleIntervalMs);

    // Initial data push
    emitDashboardData();
});
