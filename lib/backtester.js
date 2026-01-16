/**
 * Backtesting Engine
 * Simulates trading strategies on historical data
 */

const fs = require('fs');
const path = require('path');
const { calculateFeatures } = require('./feature-engine');

const DATA_DIR = path.join(__dirname, '..', 'data', 'historical');
const RESULTS_DIR = path.join(__dirname, '..', 'data', 'backtest-results');

// Ensure results directory exists
if (!fs.existsSync(RESULTS_DIR)) {
    fs.mkdirSync(RESULTS_DIR, { recursive: true });
}

/**
 * Backtester Class
 */
class Backtester {
    constructor(config = {}) {
        this.config = {
            initialCapital: config.initialCapital || 100000,
            positionSize: config.positionSize || 0.1,  // 10% of capital per trade
            maxPositions: config.maxPositions || 3,
            commission: config.commission || 0,        // Per trade commission
            slippage: config.slippage || 0.001,        // 0.1% slippage
            takeProfitPct: config.takeProfitPct || 0.20,  // 20%
            stopLossPct: config.stopLossPct || 0.50,      // 50%
            ...config
        };

        this.reset();
    }

    reset() {
        this.capital = this.config.initialCapital;
        this.positions = [];
        this.trades = [];
        this.equity = [];
        this.currentBar = null;
    }

    /**
     * Run backtest with a strategy function
     * @param {Array} bars - Historical price bars
     * @param {Function} strategy - Strategy function(bar, features, positions) => signal
     */
    run(bars, strategy) {
        this.reset();
        const features = calculateFeatures(bars);

        console.log(`\nRunning backtest on ${bars.length} bars...`);
        console.log(`Initial Capital: $${this.capital.toLocaleString()}`);

        for (let i = 0; i < bars.length; i++) {
            const bar = bars[i];
            const feature = features[i];
            this.currentBar = bar;

            // Check stop loss / take profit on existing positions
            this.checkExits(bar);

            // Get strategy signal
            const signal = strategy(bar, feature, this.positions, i, bars);

            // Execute signal
            if (signal && signal.action) {
                this.executeSignal(signal, bar);
            }

            // Record equity
            const positionValue = this.getPositionValue(bar);
            this.equity.push({
                timestamp: bar.t,
                capital: this.capital,
                positionValue: positionValue,
                totalEquity: this.capital + positionValue
            });
        }

        // Close all remaining positions at end
        this.closeAllPositions(bars[bars.length - 1]);

        return this.getResults();
    }

    /**
     * Check and execute stop loss / take profit
     */
    checkExits(bar) {
        const toClose = [];

        for (const pos of this.positions) {
            const currentPrice = bar.c;
            const entryPrice = pos.entryPrice;
            const pnlPct = pos.direction === 'long'
                ? (currentPrice - entryPrice) / entryPrice
                : (entryPrice - currentPrice) / entryPrice;

            // Take profit
            if (pnlPct >= this.config.takeProfitPct) {
                toClose.push({ position: pos, reason: 'TAKE_PROFIT', price: currentPrice });
            }
            // Stop loss
            else if (pnlPct <= -this.config.stopLossPct) {
                toClose.push({ position: pos, reason: 'STOP_LOSS', price: currentPrice });
            }
        }

        for (const { position, reason, price } of toClose) {
            this.closePosition(position, price, reason);
        }
    }

    /**
     * Execute a trading signal
     */
    executeSignal(signal, bar) {
        const { action, symbol, direction } = signal;

        if (action === 'BUY' || action === 'OPEN') {
            if (this.positions.length >= this.config.maxPositions) {
                return; // Max positions reached
            }

            const positionValue = this.capital * this.config.positionSize;
            const price = bar.c * (1 + this.config.slippage); // Apply slippage
            const shares = Math.floor(positionValue / price);

            if (shares < 1) return;

            const cost = shares * price + this.config.commission;

            if (cost > this.capital) return; // Not enough capital

            this.capital -= cost;

            const position = {
                symbol: symbol || 'UNKNOWN',
                direction: direction || 'long',
                shares: shares,
                entryPrice: price,
                entryTime: bar.t,
                cost: cost
            };

            this.positions.push(position);

        } else if (action === 'SELL' || action === 'CLOSE') {
            const pos = this.positions.find(p => p.symbol === (symbol || 'UNKNOWN'));
            if (pos) {
                this.closePosition(pos, bar.c, 'SIGNAL');
            }
        } else if (action === 'CLOSE_ALL') {
            this.closeAllPositions(bar);
        }
    }

    /**
     * Close a position
     */
    closePosition(position, price, reason) {
        const exitPrice = price * (1 - this.config.slippage); // Apply slippage
        const proceeds = position.shares * exitPrice - this.config.commission;

        const pnl = position.direction === 'long'
            ? proceeds - position.cost
            : position.cost - proceeds;

        const pnlPct = pnl / position.cost;

        this.capital += proceeds;

        const trade = {
            symbol: position.symbol,
            direction: position.direction,
            shares: position.shares,
            entryPrice: position.entryPrice,
            entryTime: position.entryTime,
            exitPrice: exitPrice,
            exitTime: this.currentBar.t,
            pnl: pnl,
            pnlPct: pnlPct,
            reason: reason
        };

        this.trades.push(trade);
        this.positions = this.positions.filter(p => p !== position);
    }

    /**
     * Close all positions
     */
    closeAllPositions(bar) {
        const positionsCopy = [...this.positions];
        for (const pos of positionsCopy) {
            this.closePosition(pos, bar.c, 'END_OF_TEST');
        }
    }

    /**
     * Get current position value
     */
    getPositionValue(bar) {
        let value = 0;
        for (const pos of this.positions) {
            const currentPrice = bar.c;
            if (pos.direction === 'long') {
                value += pos.shares * currentPrice;
            } else {
                value += pos.shares * (2 * pos.entryPrice - currentPrice);
            }
        }
        return value;
    }

    /**
     * Calculate performance metrics
     */
    getResults() {
        const totalTrades = this.trades.length;
        const winningTrades = this.trades.filter(t => t.pnl > 0);
        const losingTrades = this.trades.filter(t => t.pnl <= 0);

        const grossProfit = winningTrades.reduce((sum, t) => sum + t.pnl, 0);
        const grossLoss = Math.abs(losingTrades.reduce((sum, t) => sum + t.pnl, 0));

        const finalEquity = this.equity.length > 0
            ? this.equity[this.equity.length - 1].totalEquity
            : this.capital;

        const totalReturn = (finalEquity - this.config.initialCapital) / this.config.initialCapital;

        // Calculate max drawdown
        let peak = this.config.initialCapital;
        let maxDrawdown = 0;
        for (const eq of this.equity) {
            if (eq.totalEquity > peak) {
                peak = eq.totalEquity;
            }
            const drawdown = (peak - eq.totalEquity) / peak;
            if (drawdown > maxDrawdown) {
                maxDrawdown = drawdown;
            }
        }

        // Calculate Sharpe ratio (simplified, assuming daily returns)
        const returns = [];
        for (let i = 1; i < this.equity.length; i++) {
            const dailyReturn = (this.equity[i].totalEquity - this.equity[i - 1].totalEquity)
                / this.equity[i - 1].totalEquity;
            returns.push(dailyReturn);
        }

        const avgReturn = returns.length > 0
            ? returns.reduce((a, b) => a + b, 0) / returns.length
            : 0;
        const stdReturn = returns.length > 0
            ? Math.sqrt(returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / returns.length)
            : 0;

        const sharpeRatio = stdReturn > 0 ? (avgReturn / stdReturn) * Math.sqrt(252) : 0;

        return {
            // Capital
            initialCapital: this.config.initialCapital,
            finalCapital: finalEquity,
            totalReturn: totalReturn,
            totalReturnPct: (totalReturn * 100).toFixed(2) + '%',

            // Trades
            totalTrades: totalTrades,
            winningTrades: winningTrades.length,
            losingTrades: losingTrades.length,
            winRate: totalTrades > 0 ? (winningTrades.length / totalTrades * 100).toFixed(1) + '%' : '0%',

            // Profit/Loss
            grossProfit: grossProfit,
            grossLoss: grossLoss,
            netProfit: grossProfit - grossLoss,
            profitFactor: grossLoss > 0 ? (grossProfit / grossLoss).toFixed(2) : 'N/A',

            // Averages
            avgWin: winningTrades.length > 0
                ? (grossProfit / winningTrades.length).toFixed(2)
                : 0,
            avgLoss: losingTrades.length > 0
                ? (grossLoss / losingTrades.length).toFixed(2)
                : 0,

            // Risk metrics
            maxDrawdown: (maxDrawdown * 100).toFixed(2) + '%',
            sharpeRatio: sharpeRatio.toFixed(2),

            // Data
            trades: this.trades,
            equity: this.equity
        };
    }

    /**
     * Save results to file
     */
    saveResults(name) {
        const results = this.getResults();
        const filename = `${name}_${new Date().toISOString().split('T')[0]}.json`;
        const filepath = path.join(RESULTS_DIR, filename);

        fs.writeFileSync(filepath, JSON.stringify(results, null, 2));
        console.log(`\nResults saved to: ${filepath}`);

        return filepath;
    }

    /**
     * Print summary
     */
    printSummary() {
        const r = this.getResults();

        console.log('\n========================================');
        console.log('BACKTEST RESULTS');
        console.log('========================================');
        console.log(`Initial Capital:    $${r.initialCapital.toLocaleString()}`);
        console.log(`Final Capital:      $${r.finalCapital.toLocaleString()}`);
        console.log(`Total Return:       ${r.totalReturnPct}`);
        console.log('----------------------------------------');
        console.log(`Total Trades:       ${r.totalTrades}`);
        console.log(`Winning Trades:     ${r.winningTrades}`);
        console.log(`Losing Trades:      ${r.losingTrades}`);
        console.log(`Win Rate:           ${r.winRate}`);
        console.log('----------------------------------------');
        console.log(`Gross Profit:       $${r.grossProfit.toFixed(2)}`);
        console.log(`Gross Loss:         $${r.grossLoss.toFixed(2)}`);
        console.log(`Net Profit:         $${r.netProfit.toFixed(2)}`);
        console.log(`Profit Factor:      ${r.profitFactor}`);
        console.log('----------------------------------------');
        console.log(`Avg Win:            $${r.avgWin}`);
        console.log(`Avg Loss:           $${r.avgLoss}`);
        console.log(`Max Drawdown:       ${r.maxDrawdown}`);
        console.log(`Sharpe Ratio:       ${r.sharpeRatio}`);
        console.log('========================================\n');
    }
}

/**
 * Load historical data
 */
function loadData(symbol, timeframe) {
    const filepath = path.join(DATA_DIR, `${symbol}_${timeframe}.json`);

    if (!fs.existsSync(filepath)) {
        console.error(`Data file not found: ${filepath}`);
        console.log('Run data-collector.js first to fetch historical data.');
        return null;
    }

    const data = JSON.parse(fs.readFileSync(filepath, 'utf8'));
    return data.bars;
}

// Export
module.exports = {
    Backtester,
    loadData,
    RESULTS_DIR
};

// Example usage if run directly
if (require.main === module) {
    console.log('\n========================================');
    console.log('Backtester - Example Run');
    console.log('========================================\n');

    // Try to load data
    const bars = loadData('SPY', '1Day');

    if (bars) {
        // Simple momentum strategy
        const momentumStrategy = (bar, features, positions, i, allBars) => {
            if (!features || !features.momentum5) return null;

            // Don't trade if we already have a position
            if (positions.length > 0) return null;

            // Buy on positive momentum
            if (features.momentum5 > 0.5 && features.rsi14 < 70) {
                return { action: 'BUY', symbol: 'SPY', direction: 'long' };
            }

            return null;
        };

        const bt = new Backtester({
            initialCapital: 100000,
            positionSize: 0.1,
            takeProfitPct: 0.20,
            stopLossPct: 0.50
        });

        bt.run(bars, momentumStrategy);
        bt.printSummary();
        bt.saveResults('momentum_strategy');
    } else {
        console.log('No data available. Run this first:');
        console.log('  node lib/data-collector.js');
    }
}
