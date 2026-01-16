require('dotenv').config();
const Alpaca = require('@alpacahq/alpaca-trade-api');
const notifier = require('node-notifier');
const nodemailer = require('nodemailer');
const path = require('path');

// === EMAIL SETUP ===
const emailTransporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS
    }
});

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
        console.log('  📧 Email alert sent');
    } catch (error) {
        console.error('  ⚠ Email failed:', error.message);
    }
}

// === ALERT FUNCTION ===
async function await sendAlert(title, message, type = 'info') {
    // Console alert
    const timestamp = new Date().toLocaleString();
    console.log('\n' + '🔔'.repeat(10));
    console.log(`ALERT [${timestamp}]: ${title}`);
    console.log(message);
    console.log('🔔'.repeat(10) + '\n');

    // Desktop notification
    notifier.notify({
        title: `Trading Bot: ${title}`,
        message: message,
        sound: true,
        wait: false,
        timeout: 10
    });

    // Email notification
    await sendEmail(title, `${message}\n\nTime: ${timestamp}`);
}

const alpaca = new Alpaca({
    keyId: process.env.ALPACA_API_KEY,
    secretKey: process.env.ALPACA_SECRET_KEY,
    paper: true,
});

// === CONFIGURATION ===
const CONFIG = {
    maxPositionSize: 0.1,      // Max 10% of portfolio in one stock
    maxTotalPositions: 5,       // Max 5 different stocks at once
    stopLossPercent: 0.05,      // Sell if down 5%
    takeProfitPercent: 0.10,    // Sell if up 10%
    tradingAmount: 500,         // Amount to trade with (your $500)
};

// Stocks to watch - diversified, liquid, tradeable
const WATCHLIST = ['AAPL', 'MSFT', 'GOOGL', 'AMZN', 'NVDA', 'META', 'TSLA', 'SPY', 'QQQ', 'AMD'];

// === HELPER FUNCTIONS ===

async function getAccount() {
    return await alpaca.getAccount();
}

async function getPositions() {
    return await alpaca.getPositions();
}

async function isMarketOpen() {
    const clock = await alpaca.getClock();
    return clock.is_open;
}

async function getBars(symbol, timeframe = '1Day', limit = 20) {
    try {
        const bars = await alpaca.getBarsV2(symbol, {
            timeframe: timeframe,
            limit: limit,
        });
        const barArray = [];
        for await (const bar of bars) {
            barArray.push(bar);
        }
        return barArray;
    } catch (error) {
        console.error(`Error getting bars for ${symbol}:`, error.message);
        return [];
    }
}

async function getLatestPrice(symbol) {
    try {
        const quote = await alpaca.getLatestTrade(symbol);
        return quote.Price || quote.p;
    } catch (error) {
        console.error(`Error getting price for ${symbol}:`, error.message);
        return null;
    }
}

// === ANALYSIS FUNCTIONS ===

function calculateSMA(bars, period) {
    if (bars.length < period) return null;
    const closes = bars.slice(-period).map(b => b.ClosePrice || b.c);
    return closes.reduce((a, b) => a + b, 0) / period;
}

function calculateRSI(bars, period = 14) {
    if (bars.length < period + 1) return null;

    const closes = bars.map(b => b.ClosePrice || b.c);
    let gains = 0, losses = 0;

    for (let i = closes.length - period; i < closes.length; i++) {
        const change = closes[i] - closes[i - 1];
        if (change > 0) gains += change;
        else losses += Math.abs(change);
    }

    const avgGain = gains / period;
    const avgLoss = losses / period;

    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
}

function calculateMomentum(bars) {
    if (bars.length < 5) return 0;
    const recent = bars.slice(-5).map(b => b.ClosePrice || b.c);
    const oldest = recent[0];
    const newest = recent[recent.length - 1];
    return ((newest - oldest) / oldest) * 100;
}

// === TRADING SIGNALS ===

async function analyzeStock(symbol) {
    const bars = await getBars(symbol, '1Day', 30);
    if (bars.length < 20) {
        return { symbol, signal: 'HOLD', reason: 'Insufficient data', score: 0 };
    }

    const currentPrice = bars[bars.length - 1].ClosePrice || bars[bars.length - 1].c;
    const sma10 = calculateSMA(bars, 10);
    const sma20 = calculateSMA(bars, 20);
    const rsi = calculateRSI(bars);
    const momentum = calculateMomentum(bars);

    let score = 0;
    let reasons = [];

    // Trend following: price above moving averages
    if (currentPrice > sma10) { score += 1; reasons.push('Price > SMA10'); }
    if (currentPrice > sma20) { score += 1; reasons.push('Price > SMA20'); }
    if (sma10 > sma20) { score += 1; reasons.push('SMA10 > SMA20 (uptrend)'); }

    // RSI signals
    if (rsi < 30) { score += 2; reasons.push('RSI oversold (buy signal)'); }
    else if (rsi > 70) { score -= 2; reasons.push('RSI overbought (sell signal)'); }
    else if (rsi > 50) { score += 1; reasons.push('RSI bullish'); }

    // Momentum
    if (momentum > 2) { score += 1; reasons.push(`Positive momentum: ${momentum.toFixed(2)}%`); }
    else if (momentum < -2) { score -= 1; reasons.push(`Negative momentum: ${momentum.toFixed(2)}%`); }

    let signal = 'HOLD';
    if (score >= 3) signal = 'BUY';
    else if (score <= -2) signal = 'SELL';

    return {
        symbol,
        signal,
        score,
        price: currentPrice,
        sma10,
        sma20,
        rsi,
        momentum,
        reasons
    };
}

// === ORDER EXECUTION ===

async function executeBuy(symbol, amount) {
    try {
        const price = await getLatestPrice(symbol);
        if (!price) return null;

        const qty = Math.floor(amount / price);
        if (qty < 1) {
            console.log(`  ⚠ Cannot buy ${symbol}: price $${price.toFixed(2)} > budget $${amount}`);
            return null;
        }

        const order = await alpaca.createOrder({
            symbol: symbol,
            qty: qty,
            side: 'buy',
            type: 'market',
            time_in_force: 'day'
        });

        console.log(`  ✓ BOUGHT ${qty} shares of ${symbol} @ ~$${price.toFixed(2)}`);

        // Send alert
        await sendAlert(
            '📈 BUY ORDER EXECUTED',
            `Bought ${qty} shares of ${symbol} @ $${price.toFixed(2)}\nTotal: $${(qty * price).toFixed(2)}`
        );

        return order;
    } catch (error) {
        console.error(`  ✗ Error buying ${symbol}:`, error.message);
        return null;
    }
}

async function executeSell(symbol, qty) {
    try {
        const price = await getLatestPrice(symbol);

        const order = await alpaca.createOrder({
            symbol: symbol,
            qty: qty,
            side: 'sell',
            type: 'market',
            time_in_force: 'day'
        });

        console.log(`  ✓ SOLD ${qty} shares of ${symbol}`);

        // Send alert
        await sendAlert(
            '📉 SELL ORDER EXECUTED',
            `Sold ${qty} shares of ${symbol}${price ? ` @ ~$${price.toFixed(2)}` : ''}`
        );

        return order;
    } catch (error) {
        console.error(`  ✗ Error selling ${symbol}:`, error.message);
        return null;
    }
}

// === RISK MANAGEMENT ===

async function checkStopLossAndTakeProfit() {
    const positions = await getPositions();

    for (const pos of positions) {
        const plPercent = parseFloat(pos.unrealized_plpc);
        const plDollars = parseFloat(pos.unrealized_pl);

        if (plPercent <= -CONFIG.stopLossPercent) {
            console.log(`\n⚠ STOP LOSS triggered for ${pos.symbol} (${(plPercent * 100).toFixed(2)}%)`);
            await sendAlert(
                '🛑 STOP LOSS TRIGGERED',
                `${pos.symbol} dropped ${(plPercent * 100).toFixed(2)}%\nLoss: $${plDollars.toFixed(2)}\nSelling ${pos.qty} shares to limit losses`
            );
            await executeSell(pos.symbol, pos.qty);
        } else if (plPercent >= CONFIG.takeProfitPercent) {
            console.log(`\n💰 TAKE PROFIT triggered for ${pos.symbol} (${(plPercent * 100).toFixed(2)}%)`);
            await sendAlert(
                '💰 TAKE PROFIT TRIGGERED',
                `${pos.symbol} gained ${(plPercent * 100).toFixed(2)}%\nProfit: $${plDollars.toFixed(2)}\nSelling ${pos.qty} shares to lock in gains`
            );
            await executeSell(pos.symbol, pos.qty);
        }
    }
}

// === MAIN TRADING LOGIC ===

async function runTradingCycle() {
    console.log('\n' + '='.repeat(50));
    console.log(`🤖 TRADING CYCLE - ${new Date().toLocaleString()}`);
    console.log('='.repeat(50));

    // Check if market is open
    const marketOpen = await isMarketOpen();
    if (!marketOpen) {
        console.log('\n⏸ Market is closed. Waiting...');
        return;
    }

    // Get account info
    const account = await getAccount();
    const buyingPower = parseFloat(account.buying_power);
    console.log(`\n💰 Buying Power: $${buyingPower.toFixed(2)}`);

    // Check existing positions for stop loss / take profit
    console.log('\n📊 Checking existing positions...');
    await checkStopLossAndTakeProfit();

    // Get current positions
    const positions = await getPositions();
    const positionSymbols = positions.map(p => p.symbol);
    console.log(`   Current holdings: ${positionSymbols.length > 0 ? positionSymbols.join(', ') : 'None'}`);

    // Analyze watchlist
    console.log('\n🔍 Analyzing stocks...');
    const analyses = [];

    for (const symbol of WATCHLIST) {
        const analysis = await analyzeStock(symbol);
        analyses.push(analysis);

        const signalEmoji = analysis.signal === 'BUY' ? '🟢' : analysis.signal === 'SELL' ? '🔴' : '⚪';
        console.log(`   ${signalEmoji} ${symbol}: ${analysis.signal} (score: ${analysis.score}) - ${analysis.reasons.slice(0, 2).join(', ')}`);
    }

    // Find buy opportunities
    const buySignals = analyses
        .filter(a => a.signal === 'BUY' && !positionSymbols.includes(a.symbol))
        .sort((a, b) => b.score - a.score);

    // Execute trades if we have buying power and room for positions
    if (buySignals.length > 0 && positions.length < CONFIG.maxTotalPositions && buyingPower > CONFIG.tradingAmount) {
        console.log('\n📈 Executing buy orders...');
        const topPick = buySignals[0];
        await executeBuy(topPick.symbol, CONFIG.tradingAmount);
    } else if (buySignals.length === 0) {
        console.log('\n   No strong buy signals right now');
    } else if (positions.length >= CONFIG.maxTotalPositions) {
        console.log('\n   Max positions reached, holding');
    }

    // Summary
    const updatedPositions = await getPositions();
    console.log('\n📋 PORTFOLIO SUMMARY:');
    if (updatedPositions.length === 0) {
        console.log('   No positions');
    } else {
        let totalPL = 0;
        for (const pos of updatedPositions) {
            const pl = parseFloat(pos.unrealized_pl);
            totalPL += pl;
            console.log(`   ${pos.symbol}: ${pos.qty} shares | P/L: $${pl.toFixed(2)}`);
        }
        console.log(`   TOTAL P/L: $${totalPL.toFixed(2)}`);
    }
}

// === RUN BOT ===

async function main() {
    console.log('🚀 AI TRADING BOT v1.0');
    console.log('========================');
    console.log('Mode: PAPER TRADING (simulated money)');
    console.log(`Trading amount: $${CONFIG.tradingAmount}`);
    console.log(`Stop loss: ${CONFIG.stopLossPercent * 100}%`);
    console.log(`Take profit: ${CONFIG.takeProfitPercent * 100}%`);
    console.log(`Watchlist: ${WATCHLIST.join(', ')}`);

    // Run initial cycle
    await runTradingCycle();

    // Run every 5 minutes
    console.log('\n⏰ Bot will run every 5 minutes...');
    setInterval(runTradingCycle, 5 * 60 * 1000);
}

main().catch(console.error);
