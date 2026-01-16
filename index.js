require('dotenv').config();
const Alpaca = require('@alpacahq/alpaca-trade-api');

const alpaca = new Alpaca({
    keyId: process.env.ALPACA_API_KEY,
    secretKey: process.env.ALPACA_SECRET_KEY,
    paper: true, // Paper trading mode
});

async function getAccount() {
    try {
        const account = await alpaca.getAccount();
        console.log('\n=== ACCOUNT INFO ===');
        console.log(`Status: ${account.status}`);
        console.log(`Cash: $${parseFloat(account.cash).toFixed(2)}`);
        console.log(`Portfolio Value: $${parseFloat(account.portfolio_value).toFixed(2)}`);
        console.log(`Buying Power: $${parseFloat(account.buying_power).toFixed(2)}`);
        return account;
    } catch (error) {
        console.error('Error getting account:', error.message);
    }
}

async function getPositions() {
    try {
        const positions = await alpaca.getPositions();
        console.log('\n=== CURRENT POSITIONS ===');
        if (positions.length === 0) {
            console.log('No open positions');
        } else {
            positions.forEach(pos => {
                const profitLoss = parseFloat(pos.unrealized_pl);
                const plPercent = parseFloat(pos.unrealized_plpc) * 100;
                console.log(`${pos.symbol}: ${pos.qty} shares @ $${parseFloat(pos.avg_entry_price).toFixed(2)} | P/L: $${profitLoss.toFixed(2)} (${plPercent.toFixed(2)}%)`);
            });
        }
        return positions;
    } catch (error) {
        console.error('Error getting positions:', error.message);
    }
}

async function isMarketOpen() {
    try {
        const clock = await alpaca.getClock();
        console.log('\n=== MARKET STATUS ===');
        console.log(`Market is ${clock.is_open ? 'OPEN' : 'CLOSED'}`);
        console.log(`Next open: ${clock.next_open}`);
        console.log(`Next close: ${clock.next_close}`);
        return clock.is_open;
    } catch (error) {
        console.error('Error checking market:', error.message);
    }
}

async function buyStock(symbol, qty) {
    try {
        const order = await alpaca.createOrder({
            symbol: symbol,
            qty: qty,
            side: 'buy',
            type: 'market',
            time_in_force: 'day'
        });
        console.log(`\n✓ BUY ORDER PLACED: ${qty} shares of ${symbol}`);
        console.log(`Order ID: ${order.id}`);
        return order;
    } catch (error) {
        console.error(`Error buying ${symbol}:`, error.message);
    }
}

async function sellStock(symbol, qty) {
    try {
        const order = await alpaca.createOrder({
            symbol: symbol,
            qty: qty,
            side: 'sell',
            type: 'market',
            time_in_force: 'day'
        });
        console.log(`\n✓ SELL ORDER PLACED: ${qty} shares of ${symbol}`);
        console.log(`Order ID: ${order.id}`);
        return order;
    } catch (error) {
        console.error(`Error selling ${symbol}:`, error.message);
    }
}

async function getStockPrice(symbol) {
    try {
        const quote = await alpaca.getLatestQuote(symbol);
        return quote.AskPrice || quote.ap;
    } catch (error) {
        console.error(`Error getting price for ${symbol}:`, error.message);
    }
}

// Main function - test the connection
async function main() {
    console.log('🚀 TRADING BOT STARTING...\n');
    console.log('Connected to: PAPER TRADING (simulated money)');

    await getAccount();
    await getPositions();
    await isMarketOpen();

    console.log('\n=== BOT READY ===');
    console.log('Connection successful! Your bot is ready to trade.');
}

main();
