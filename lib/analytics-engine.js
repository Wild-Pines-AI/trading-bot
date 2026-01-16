/**
 * Analytics Engine Module
 * Calculates trading performance metrics and maintains trade journal
 */

const fs = require('fs');
const path = require('path');

class AnalyticsEngine {
    constructor(config = {}) {
        this.dataDir = config.dataDir || path.join(__dirname, '..', 'data', 'analytics');
        this.journalFile = path.join(this.dataDir, 'trade_journal.json');
        this.dailyStatsFile = path.join(this.dataDir, 'daily_stats.json');

        // Ensure data directory exists
        if (!fs.existsSync(this.dataDir)) {
            fs.mkdirSync(this.dataDir, { recursive: true });
        }

        // Load existing data
        this.trades = this.loadTrades();
        this.dailyStats = this.loadDailyStats();

        // Current session tracking
        this.sessionStart = new Date();
        this.sessionTrades = [];
        this.equityCurve = [];

        console.log(`Analytics Engine initialized. ${this.trades.length} historical trades loaded.`);
    }

    /**
     * Load trades from journal file
     */
    loadTrades() {
        try {
            if (fs.existsSync(this.journalFile)) {
                const data = fs.readFileSync(this.journalFile, 'utf8');
                return JSON.parse(data);
            }
        } catch (e) {
            console.log('Could not load trade journal:', e.message);
        }
        return [];
    }

    /**
     * Load daily stats
     */
    loadDailyStats() {
        try {
            if (fs.existsSync(this.dailyStatsFile)) {
                const data = fs.readFileSync(this.dailyStatsFile, 'utf8');
                return JSON.parse(data);
            }
        } catch (e) {
            console.log('Could not load daily stats:', e.message);
        }
        return {};
    }

    /**
     * Save trades to journal file
     */
    saveTrades() {
        try {
            fs.writeFileSync(this.journalFile, JSON.stringify(this.trades, null, 2));
        } catch (e) {
            console.error('Could not save trade journal:', e.message);
        }
    }

    /**
     * Save daily stats
     */
    saveDailyStats() {
        try {
            fs.writeFileSync(this.dailyStatsFile, JSON.stringify(this.dailyStats, null, 2));
        } catch (e) {
            console.error('Could not save daily stats:', e.message);
        }
    }

    /**
     * Record a new trade
     */
    recordTrade(trade) {
        const enrichedTrade = {
            id: `trade_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
            timestamp: new Date().toISOString(),
            date: new Date().toISOString().split('T')[0],
            ...trade,
            // Calculated fields
            plPercent: trade.entryPrice && trade.exitPrice ?
                ((trade.exitPrice - trade.entryPrice) / trade.entryPrice) * 100 : null,
            holdingTimeMs: trade.entryTime && trade.exitTime ?
                new Date(trade.exitTime) - new Date(trade.entryTime) : null
        };

        this.trades.push(enrichedTrade);
        this.sessionTrades.push(enrichedTrade);

        // Update daily stats
        this.updateDailyStats(enrichedTrade);

        // Save to disk
        this.saveTrades();

        return enrichedTrade;
    }

    /**
     * Update daily statistics
     */
    updateDailyStats(trade) {
        const date = trade.date;

        if (!this.dailyStats[date]) {
            this.dailyStats[date] = {
                trades: 0,
                wins: 0,
                losses: 0,
                totalPnL: 0,
                grossProfit: 0,
                grossLoss: 0,
                largestWin: 0,
                largestLoss: 0,
                startingBalance: trade.accountBalance || 0,
                endingBalance: trade.accountBalance || 0
            };
        }

        const stats = this.dailyStats[date];
        stats.trades++;

        if (trade.pnl > 0) {
            stats.wins++;
            stats.grossProfit += trade.pnl;
            stats.largestWin = Math.max(stats.largestWin, trade.pnl);
        } else if (trade.pnl < 0) {
            stats.losses++;
            stats.grossLoss += Math.abs(trade.pnl);
            stats.largestLoss = Math.min(stats.largestLoss, trade.pnl);
        }

        stats.totalPnL += trade.pnl || 0;
        stats.endingBalance = trade.accountBalance || stats.endingBalance;

        this.saveDailyStats();
    }

    /**
     * Record equity point for curve
     */
    recordEquityPoint(balance, timestamp = new Date()) {
        this.equityCurve.push({
            timestamp: timestamp.toISOString(),
            balance
        });

        // Keep last 1000 points
        if (this.equityCurve.length > 1000) {
            this.equityCurve = this.equityCurve.slice(-1000);
        }
    }

    /**
     * Calculate win rate
     */
    calculateWinRate(trades = this.trades) {
        if (trades.length === 0) return 0;
        const wins = trades.filter(t => t.pnl > 0).length;
        return wins / trades.length;
    }

    /**
     * Calculate profit factor
     */
    calculateProfitFactor(trades = this.trades) {
        const grossProfit = trades.filter(t => t.pnl > 0).reduce((sum, t) => sum + t.pnl, 0);
        const grossLoss = Math.abs(trades.filter(t => t.pnl < 0).reduce((sum, t) => sum + t.pnl, 0));

        if (grossLoss === 0) return grossProfit > 0 ? Infinity : 0;
        return grossProfit / grossLoss;
    }

    /**
     * Calculate Sharpe ratio (annualized)
     */
    calculateSharpeRatio(trades = this.trades, riskFreeRate = 0.05) {
        if (trades.length < 2) return 0;

        const returns = trades.map(t => t.plPercent || 0).filter(r => r !== null);
        if (returns.length < 2) return 0;

        const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
        const variance = returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / (returns.length - 1);
        const stdDev = Math.sqrt(variance);

        if (stdDev === 0) return 0;

        // Annualize (assuming ~252 trading days, ~6.5 hours/day, depends on trade frequency)
        const tradesPerDay = this.estimateTradesPerDay(trades);
        const annualizationFactor = Math.sqrt(252 * tradesPerDay);

        const dailyRiskFreeRate = riskFreeRate / 252;
        const excessReturn = avgReturn - dailyRiskFreeRate;

        return (excessReturn / stdDev) * annualizationFactor;
    }

    /**
     * Estimate trades per day
     */
    estimateTradesPerDay(trades) {
        if (trades.length < 2) return 1;

        const dates = [...new Set(trades.map(t => t.date))];
        return trades.length / Math.max(1, dates.length);
    }

    /**
     * Calculate maximum drawdown
     */
    calculateMaxDrawdown(trades = this.trades) {
        if (trades.length === 0) return { maxDrawdown: 0, maxDrawdownPercent: 0 };

        let peak = 0;
        let maxDrawdown = 0;
        let runningPnL = 0;

        for (const trade of trades) {
            runningPnL += trade.pnl || 0;
            peak = Math.max(peak, runningPnL);
            const drawdown = peak - runningPnL;
            maxDrawdown = Math.max(maxDrawdown, drawdown);
        }

        const maxDrawdownPercent = peak > 0 ? (maxDrawdown / peak) * 100 : 0;

        return { maxDrawdown, maxDrawdownPercent };
    }

    /**
     * Calculate average win and loss
     */
    calculateAvgWinLoss(trades = this.trades) {
        const wins = trades.filter(t => t.pnl > 0);
        const losses = trades.filter(t => t.pnl < 0);

        const avgWin = wins.length > 0 ?
            wins.reduce((sum, t) => sum + t.pnl, 0) / wins.length : 0;
        const avgLoss = losses.length > 0 ?
            Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0) / losses.length) : 0;

        return { avgWin, avgLoss, riskRewardRatio: avgLoss > 0 ? avgWin / avgLoss : 0 };
    }

    /**
     * Calculate consecutive wins/losses
     */
    calculateStreaks(trades = this.trades) {
        let maxWinStreak = 0;
        let maxLossStreak = 0;
        let currentWinStreak = 0;
        let currentLossStreak = 0;

        for (const trade of trades) {
            if (trade.pnl > 0) {
                currentWinStreak++;
                currentLossStreak = 0;
                maxWinStreak = Math.max(maxWinStreak, currentWinStreak);
            } else if (trade.pnl < 0) {
                currentLossStreak++;
                currentWinStreak = 0;
                maxLossStreak = Math.max(maxLossStreak, currentLossStreak);
            }
        }

        return {
            maxWinStreak,
            maxLossStreak,
            currentWinStreak,
            currentLossStreak
        };
    }

    /**
     * Calculate holding time statistics
     */
    calculateHoldingTimeStats(trades = this.trades) {
        const holdingTimes = trades
            .filter(t => t.holdingTimeMs)
            .map(t => t.holdingTimeMs);

        if (holdingTimes.length === 0) {
            return { avgHoldingTimeMs: 0, minHoldingTimeMs: 0, maxHoldingTimeMs: 0 };
        }

        return {
            avgHoldingTimeMs: holdingTimes.reduce((a, b) => a + b, 0) / holdingTimes.length,
            minHoldingTimeMs: Math.min(...holdingTimes),
            maxHoldingTimeMs: Math.max(...holdingTimes)
        };
    }

    /**
     * Get comprehensive performance metrics
     */
    getPerformanceMetrics(trades = this.trades) {
        const winRate = this.calculateWinRate(trades);
        const profitFactor = this.calculateProfitFactor(trades);
        const sharpeRatio = this.calculateSharpeRatio(trades);
        const { maxDrawdown, maxDrawdownPercent } = this.calculateMaxDrawdown(trades);
        const { avgWin, avgLoss, riskRewardRatio } = this.calculateAvgWinLoss(trades);
        const streaks = this.calculateStreaks(trades);
        const holdingTime = this.calculateHoldingTimeStats(trades);

        const totalPnL = trades.reduce((sum, t) => sum + (t.pnl || 0), 0);
        const totalTrades = trades.length;
        const wins = trades.filter(t => t.pnl > 0).length;
        const losses = trades.filter(t => t.pnl < 0).length;

        return {
            summary: {
                totalTrades,
                wins,
                losses,
                winRate: (winRate * 100).toFixed(1) + '%',
                totalPnL: totalPnL.toFixed(2),
                avgPnLPerTrade: totalTrades > 0 ? (totalPnL / totalTrades).toFixed(2) : '0.00'
            },
            ratios: {
                profitFactor: profitFactor === Infinity ? '∞' : profitFactor.toFixed(2),
                sharpeRatio: sharpeRatio.toFixed(2),
                riskRewardRatio: riskRewardRatio.toFixed(2)
            },
            risk: {
                maxDrawdown: maxDrawdown.toFixed(2),
                maxDrawdownPercent: maxDrawdownPercent.toFixed(1) + '%'
            },
            averages: {
                avgWin: avgWin.toFixed(2),
                avgLoss: avgLoss.toFixed(2)
            },
            streaks,
            holdingTime: {
                avgMinutes: (holdingTime.avgHoldingTimeMs / 60000).toFixed(1),
                minMinutes: (holdingTime.minHoldingTimeMs / 60000).toFixed(1),
                maxMinutes: (holdingTime.maxHoldingTimeMs / 60000).toFixed(1)
            }
        };
    }

    /**
     * Get metrics for a specific period
     */
    getMetricsForPeriod(period = 'day') {
        const now = new Date();
        let startDate;

        switch (period) {
            case 'day':
                startDate = new Date(now.setHours(0, 0, 0, 0));
                break;
            case 'week':
                startDate = new Date(now.setDate(now.getDate() - 7));
                break;
            case 'month':
                startDate = new Date(now.setMonth(now.getMonth() - 1));
                break;
            case 'all':
            default:
                return this.getPerformanceMetrics(this.trades);
        }

        const periodTrades = this.trades.filter(t =>
            new Date(t.timestamp) >= startDate
        );

        return {
            period,
            startDate: startDate.toISOString(),
            ...this.getPerformanceMetrics(periodTrades)
        };
    }

    /**
     * Get daily performance summary
     */
    getDailyPerformance(days = 30) {
        const dates = Object.keys(this.dailyStats).sort().slice(-days);
        return dates.map(date => ({
            date,
            ...this.dailyStats[date],
            winRate: this.dailyStats[date].trades > 0 ?
                ((this.dailyStats[date].wins / this.dailyStats[date].trades) * 100).toFixed(1) + '%' : '0%'
        }));
    }

    /**
     * Get trade journal entries
     */
    getTradeJournal(options = {}) {
        let trades = [...this.trades];

        // Filter by date range
        if (options.startDate) {
            trades = trades.filter(t => new Date(t.timestamp) >= new Date(options.startDate));
        }
        if (options.endDate) {
            trades = trades.filter(t => new Date(t.timestamp) <= new Date(options.endDate));
        }

        // Filter by symbol
        if (options.symbol) {
            trades = trades.filter(t => t.symbol?.includes(options.symbol));
        }

        // Filter by result
        if (options.result === 'win') {
            trades = trades.filter(t => t.pnl > 0);
        } else if (options.result === 'loss') {
            trades = trades.filter(t => t.pnl < 0);
        }

        // Sort
        if (options.sort === 'pnl') {
            trades.sort((a, b) => (b.pnl || 0) - (a.pnl || 0));
        } else {
            trades.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        }

        // Limit
        if (options.limit) {
            trades = trades.slice(0, options.limit);
        }

        return trades;
    }

    /**
     * Export trades to CSV
     */
    exportToCSV(trades = this.trades) {
        const headers = [
            'ID', 'Date', 'Time', 'Symbol', 'Type', 'Direction',
            'Entry Price', 'Exit Price', 'Quantity', 'P/L', 'P/L %',
            'Holding Time (min)', 'Reason', 'ML Confidence', 'Market Regime'
        ];

        const rows = trades.map(t => [
            t.id,
            t.date,
            new Date(t.timestamp).toLocaleTimeString(),
            t.symbol,
            t.type,
            t.direction,
            t.entryPrice?.toFixed(2) || '',
            t.exitPrice?.toFixed(2) || '',
            t.quantity || t.qty || '',
            t.pnl?.toFixed(2) || '',
            t.plPercent?.toFixed(2) || '',
            t.holdingTimeMs ? (t.holdingTimeMs / 60000).toFixed(1) : '',
            t.reason || '',
            t.mlConfidence?.toFixed(2) || '',
            t.marketRegime || ''
        ]);

        const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
        return csv;
    }

    /**
     * Export trades to JSON
     */
    exportToJSON(trades = this.trades) {
        return JSON.stringify(trades, null, 2);
    }

    /**
     * Save export to file
     */
    saveExport(format = 'csv', filename = null) {
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        const defaultFilename = `trades_export_${timestamp}`;

        const exportDir = path.join(this.dataDir, 'exports');
        if (!fs.existsSync(exportDir)) {
            fs.mkdirSync(exportDir, { recursive: true });
        }

        const filePath = path.join(exportDir, `${filename || defaultFilename}.${format}`);

        if (format === 'csv') {
            fs.writeFileSync(filePath, this.exportToCSV());
        } else {
            fs.writeFileSync(filePath, this.exportToJSON());
        }

        return filePath;
    }

    /**
     * Get equity curve data
     */
    getEquityCurve() {
        return this.equityCurve;
    }

    /**
     * Get session statistics
     */
    getSessionStats() {
        return {
            sessionStart: this.sessionStart.toISOString(),
            sessionDurationMs: Date.now() - this.sessionStart.getTime(),
            tradesThisSession: this.sessionTrades.length,
            sessionPnL: this.sessionTrades.reduce((sum, t) => sum + (t.pnl || 0), 0),
            metrics: this.getPerformanceMetrics(this.sessionTrades)
        };
    }

    /**
     * Get dashboard data
     */
    getDashboardData() {
        const allTimeMetrics = this.getPerformanceMetrics();
        const todayMetrics = this.getMetricsForPeriod('day');
        const weekMetrics = this.getMetricsForPeriod('week');
        const streaks = this.calculateStreaks();

        return {
            allTime: allTimeMetrics,
            today: todayMetrics,
            week: weekMetrics,
            streaks,
            recentTrades: this.getTradeJournal({ limit: 10 }),
            equityCurve: this.equityCurve.slice(-100),
            dailyPerformance: this.getDailyPerformance(7)
        };
    }
}

// Singleton instance
let instance = null;

function getAnalyticsEngine(config) {
    if (!instance) {
        instance = new AnalyticsEngine(config);
    }
    return instance;
}

module.exports = {
    AnalyticsEngine,
    getAnalyticsEngine
};
