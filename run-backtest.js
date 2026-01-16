/**
 * Run Backtests
 * Compare multiple strategies on historical data
 */

require('dotenv').config();
const { Backtester, loadData } = require('./lib/backtester');
const strategies = require('./strategies/momentum');
const fs = require('fs');
const path = require('path');

// Configuration
const CONFIG = {
    initialCapital: 100000,
    positionSize: 0.10,      // 10% per trade
    maxPositions: 1,         // Single position (like current bot)
    takeProfitPct: 0.20,     // 20%
    stopLossPct: 0.50,       // 50%
    commission: 0,
    slippage: 0.001          // 0.1%
};

// Strategies to test
const STRATEGIES = [
    { name: 'Current Momentum', fn: strategies.currentMomentumStrategy },
    { name: 'Conservative Momentum', fn: strategies.conservativeMomentumStrategy },
    { name: 'RSI Mean Reversion', fn: strategies.rsiMeanReversionStrategy },
    { name: 'Bollinger Bounce', fn: strategies.bollingerBounceStrategy },
    { name: 'Multi-Signal', fn: strategies.multiSignalStrategy }
];

async function runAllBacktests() {
    console.log('\n========================================');
    console.log('STRATEGY COMPARISON BACKTEST');
    console.log('========================================\n');

    // Load data
    const spyDaily = loadData('SPY', '1Day');
    const spyIntraday = loadData('SPY', '1Min');

    if (!spyDaily) {
        console.error('No data found. Run data-collector.js first.');
        return;
    }

    console.log(`Daily bars: ${spyDaily.length}`);
    console.log(`Intraday bars: ${spyIntraday ? spyIntraday.length : 'N/A'}`);
    console.log(`Test Period: ${spyDaily[0].t} to ${spyDaily[spyDaily.length - 1].t}`);
    console.log(`Config: $${CONFIG.initialCapital} initial, ${CONFIG.positionSize * 100}% position size`);
    console.log(`Take Profit: ${CONFIG.takeProfitPct * 100}%, Stop Loss: ${CONFIG.stopLossPct * 100}%`);

    const results = [];

    // Test each strategy on daily data
    console.log('\n--- DAILY TIMEFRAME RESULTS ---\n');

    for (const strat of STRATEGIES) {
        console.log(`\nTesting: ${strat.name}...`);

        const bt = new Backtester(CONFIG);
        bt.run(spyDaily, strat.fn);

        const r = bt.getResults();
        results.push({
            strategy: strat.name,
            timeframe: 'Daily',
            ...r
        });

        console.log(`  Return: ${r.totalReturnPct} | Win Rate: ${r.winRate} | Sharpe: ${r.sharpeRatio} | Max DD: ${r.maxDrawdown} | Trades: ${r.totalTrades}`);

        // Save detailed results
        bt.saveResults(`${strat.name.replace(/\s+/g, '_')}_daily`);
    }

    // Test on intraday data (if available)
    if (spyIntraday && spyIntraday.length > 0) {
        console.log('\n--- INTRADAY (1-MIN) TIMEFRAME RESULTS ---\n');

        // Use tighter stops for intraday
        const intradayConfig = {
            ...CONFIG,
            takeProfitPct: 0.05,   // 5% for intraday
            stopLossPct: 0.02     // 2% for intraday
        };

        for (const strat of STRATEGIES) {
            console.log(`\nTesting: ${strat.name} (Intraday)...`);

            const bt = new Backtester(intradayConfig);
            bt.run(spyIntraday, strat.fn);

            const r = bt.getResults();
            results.push({
                strategy: strat.name,
                timeframe: 'Intraday',
                ...r
            });

            console.log(`  Return: ${r.totalReturnPct} | Win Rate: ${r.winRate} | Sharpe: ${r.sharpeRatio} | Max DD: ${r.maxDrawdown} | Trades: ${r.totalTrades}`);
        }
    }

    // Summary comparison table
    console.log('\n========================================');
    console.log('SUMMARY COMPARISON');
    console.log('========================================\n');

    console.log('Strategy                    | Timeframe | Return   | Win Rate | Sharpe | Max DD  | Trades | Profit Factor');
    console.log('----------------------------|-----------|----------|----------|--------|---------|--------|-------------');

    for (const r of results) {
        const name = r.strategy.padEnd(27);
        const tf = r.timeframe.padEnd(9);
        const ret = r.totalReturnPct.padStart(8);
        const win = r.winRate.padStart(8);
        const sharpe = r.sharpeRatio.padStart(6);
        const dd = r.maxDrawdown.padStart(7);
        const trades = String(r.totalTrades).padStart(6);
        const pf = String(r.profitFactor).padStart(13);

        console.log(`${name} | ${tf} | ${ret} | ${win} | ${sharpe} | ${dd} | ${trades} | ${pf}`);
    }

    // Save summary
    const summaryPath = path.join(__dirname, 'data', 'backtest-results', 'summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify({
        runDate: new Date().toISOString(),
        config: CONFIG,
        results: results.map(r => ({
            strategy: r.strategy,
            timeframe: r.timeframe,
            totalReturn: r.totalReturnPct,
            winRate: r.winRate,
            sharpeRatio: r.sharpeRatio,
            maxDrawdown: r.maxDrawdown,
            totalTrades: r.totalTrades,
            profitFactor: r.profitFactor,
            netProfit: r.netProfit
        }))
    }, null, 2));

    console.log(`\nSummary saved to: ${summaryPath}`);

    // Recommendation
    console.log('\n========================================');
    console.log('ANALYSIS & RECOMMENDATIONS');
    console.log('========================================\n');

    // Find best strategy by Sharpe ratio
    const dailyResults = results.filter(r => r.timeframe === 'Daily');
    const bestBySharpe = dailyResults.reduce((best, r) =>
        parseFloat(r.sharpeRatio) > parseFloat(best.sharpeRatio) ? r : best
    );

    const bestByReturn = dailyResults.reduce((best, r) =>
        parseFloat(r.totalReturn) > parseFloat(best.totalReturn) ? r : best
    );

    console.log(`Best by Sharpe Ratio: ${bestBySharpe.strategy} (${bestBySharpe.sharpeRatio})`);
    console.log(`Best by Total Return: ${bestByReturn.strategy} (${bestByReturn.totalReturnPct})`);

    // Check if current strategy meets targets
    const currentStrat = dailyResults.find(r => r.strategy === 'Current Momentum');
    if (currentStrat) {
        console.log('\nCurrent Strategy Assessment:');
        console.log(`  Sharpe Ratio: ${currentStrat.sharpeRatio} (Target: > 1.5) ${parseFloat(currentStrat.sharpeRatio) > 1.5 ? '✓' : '✗'}`);
        console.log(`  Max Drawdown: ${currentStrat.maxDrawdown} (Target: < 15%) ${parseFloat(currentStrat.maxDrawdown) < 15 ? '✓' : '✗'}`);
        console.log(`  Win Rate: ${currentStrat.winRate} (Target: > 55%) ${parseFloat(currentStrat.winRate) > 55 ? '✓' : '✗'}`);
        console.log(`  Profit Factor: ${currentStrat.profitFactor} (Target: > 2.0) ${parseFloat(currentStrat.profitFactor) > 2 ? '✓' : '✗'}`);
    }
}

// Run
runAllBacktests().catch(console.error);
