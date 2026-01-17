/**
 * Strategy Manager - Manages multiple trading strategies with virtual portfolios
 * Each strategy has its own $500 balance, settings, and trade history
 */

const fs = require('fs');
const path = require('path');

class StrategyManager {
    constructor(options = {}) {
        this.dataPath = options.dataPath || path.join(__dirname, '..', 'data', 'strategies.json');
        this.strategies = {};
        this.defaultBalance = options.defaultBalance || 500;

        // Load existing strategies
        this.loadStrategies();
    }

    loadStrategies() {
        try {
            if (fs.existsSync(this.dataPath)) {
                const data = JSON.parse(fs.readFileSync(this.dataPath, 'utf8'));
                this.strategies = data.strategies || {};
                console.log(`📊 Loaded ${Object.keys(this.strategies).length} strategies`);
            }
        } catch (e) {
            console.log('No existing strategies found, starting fresh');
            this.strategies = {};
        }
    }

    saveStrategies() {
        try {
            const dir = path.dirname(this.dataPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(this.dataPath, JSON.stringify({ strategies: this.strategies }, null, 2));
        } catch (e) {
            console.error('Failed to save strategies:', e.message);
        }
    }

    createStrategy(config) {
        const id = config.id || `strategy_${Date.now()}`;

        const strategy = {
            id,
            name: config.name || `Strategy ${Object.keys(this.strategies).length + 1}`,
            description: config.description || '',
            createdAt: new Date().toISOString(),

            // Balance tracking
            startingBalance: config.startingBalance || this.defaultBalance,
            currentBalance: config.startingBalance || this.defaultBalance,

            // Trading settings
            settings: {
                symbols: config.symbols || ['SPY'],
                takeProfitPercent: config.takeProfitPercent || 0.20,
                stopLossPercent: config.stopLossPercent || 0.50,
                tradingAmount: config.tradingAmount || 100,
                maxPositions: config.maxPositions || 1,
                optionType: config.optionType || 'both', // 'call', 'put', 'both'
                tradeWindows: config.tradeWindows || {
                    firstHour: true,
                    midDay: true,
                    lastHour: true
                }
            },

            // State
            isActive: config.isActive !== undefined ? config.isActive : true,

            // Performance tracking
            stats: {
                totalTrades: 0,
                wins: 0,
                losses: 0,
                totalPnL: 0,
                bestTrade: 0,
                worstTrade: 0,
                winStreak: 0,
                loseStreak: 0,
                currentStreak: 0,
                maxDrawdown: 0,
                peakBalance: config.startingBalance || this.defaultBalance
            },

            // Current positions (virtual)
            positions: [],

            // Trade history
            trades: []
        };

        this.strategies[id] = strategy;
        this.saveStrategies();

        console.log(`📈 Created strategy: ${strategy.name} with $${strategy.startingBalance}`);
        return strategy;
    }

    getStrategy(id) {
        return this.strategies[id];
    }

    getAllStrategies() {
        return Object.values(this.strategies);
    }

    getActiveStrategies() {
        return Object.values(this.strategies).filter(s => s.isActive);
    }

    updateStrategy(id, updates) {
        if (!this.strategies[id]) {
            throw new Error(`Strategy ${id} not found`);
        }

        const strategy = this.strategies[id];

        // Update allowed fields
        if (updates.name) strategy.name = updates.name;
        if (updates.description !== undefined) strategy.description = updates.description;
        if (updates.isActive !== undefined) strategy.isActive = updates.isActive;

        // Update settings
        if (updates.settings) {
            strategy.settings = { ...strategy.settings, ...updates.settings };
        }

        this.saveStrategies();
        return strategy;
    }

    deleteStrategy(id) {
        if (!this.strategies[id]) {
            throw new Error(`Strategy ${id} not found`);
        }

        const name = this.strategies[id].name;
        delete this.strategies[id];
        this.saveStrategies();

        console.log(`🗑️ Deleted strategy: ${name}`);
        return true;
    }

    // Record a virtual position entry
    openPosition(strategyId, position) {
        const strategy = this.strategies[strategyId];
        if (!strategy) throw new Error(`Strategy ${strategyId} not found`);

        const pos = {
            id: `pos_${Date.now()}`,
            symbol: position.symbol,
            underlying: position.underlying,
            type: position.type, // 'call' or 'put'
            strike: position.strike,
            qty: position.qty,
            entryPrice: position.entryPrice,
            entryTime: new Date().toISOString(),
            status: 'open'
        };

        strategy.positions.push(pos);
        this.saveStrategies();

        console.log(`📈 [${strategy.name}] Opened: ${pos.qty}x ${pos.symbol} @ $${pos.entryPrice}`);
        return pos;
    }

    // Close a virtual position
    closePosition(strategyId, positionId, exitPrice, reason = '') {
        const strategy = this.strategies[strategyId];
        if (!strategy) throw new Error(`Strategy ${strategyId} not found`);

        const posIndex = strategy.positions.findIndex(p => p.id === positionId);
        if (posIndex === -1) throw new Error(`Position ${positionId} not found`);

        const pos = strategy.positions[posIndex];
        const pnl = (exitPrice - pos.entryPrice) * pos.qty * 100; // Options are 100 shares

        // Record the trade
        const trade = {
            id: `trade_${Date.now()}`,
            positionId: pos.id,
            symbol: pos.symbol,
            underlying: pos.underlying,
            type: pos.type,
            strike: pos.strike,
            qty: pos.qty,
            entryPrice: pos.entryPrice,
            exitPrice: exitPrice,
            entryTime: pos.entryTime,
            exitTime: new Date().toISOString(),
            pnl: pnl,
            pnlPercent: ((exitPrice - pos.entryPrice) / pos.entryPrice) * 100,
            reason: reason
        };

        strategy.trades.unshift(trade);
        if (strategy.trades.length > 100) strategy.trades = strategy.trades.slice(0, 100);

        // Update balance
        strategy.currentBalance += pnl;

        // Update stats
        strategy.stats.totalTrades++;
        strategy.stats.totalPnL += pnl;

        if (pnl > 0) {
            strategy.stats.wins++;
            strategy.stats.bestTrade = Math.max(strategy.stats.bestTrade, pnl);
            strategy.stats.currentStreak = strategy.stats.currentStreak > 0 ? strategy.stats.currentStreak + 1 : 1;
            strategy.stats.winStreak = Math.max(strategy.stats.winStreak, strategy.stats.currentStreak);
        } else {
            strategy.stats.losses++;
            strategy.stats.worstTrade = Math.min(strategy.stats.worstTrade, pnl);
            strategy.stats.currentStreak = strategy.stats.currentStreak < 0 ? strategy.stats.currentStreak - 1 : -1;
            strategy.stats.loseStreak = Math.max(strategy.stats.loseStreak, Math.abs(strategy.stats.currentStreak));
        }

        // Track peak and drawdown
        if (strategy.currentBalance > strategy.stats.peakBalance) {
            strategy.stats.peakBalance = strategy.currentBalance;
        }
        const drawdown = ((strategy.stats.peakBalance - strategy.currentBalance) / strategy.stats.peakBalance) * 100;
        strategy.stats.maxDrawdown = Math.max(strategy.stats.maxDrawdown, drawdown);

        // Remove from positions
        strategy.positions.splice(posIndex, 1);

        this.saveStrategies();

        const emoji = pnl >= 0 ? '💰' : '🛑';
        console.log(`${emoji} [${strategy.name}] Closed: ${pos.symbol} for ${pnl >= 0 ? '+' : ''}$${pnl.toFixed(2)} (${reason})`);

        return trade;
    }

    // Get position by symbol for a strategy
    getPositionBySymbol(strategyId, symbol) {
        const strategy = this.strategies[strategyId];
        if (!strategy) return null;
        return strategy.positions.find(p => p.symbol === symbol);
    }

    // Check all strategies for stop loss / take profit
    checkExits(strategyId, optionSymbol, currentPrice) {
        const strategy = this.strategies[strategyId];
        if (!strategy) return null;

        const pos = strategy.positions.find(p => p.symbol === optionSymbol);
        if (!pos) return null;

        const plPercent = (currentPrice - pos.entryPrice) / pos.entryPrice;

        // Check take profit
        if (plPercent >= strategy.settings.takeProfitPercent) {
            return { action: 'close', reason: `Take Profit +${(plPercent * 100).toFixed(0)}%`, price: currentPrice };
        }

        // Check stop loss
        if (plPercent <= -strategy.settings.stopLossPercent) {
            return { action: 'close', reason: `Stop Loss ${(plPercent * 100).toFixed(0)}%`, price: currentPrice };
        }

        return null;
    }

    // Get dashboard data for all strategies
    getDashboardData() {
        const strategies = Object.values(this.strategies).map(s => ({
            id: s.id,
            name: s.name,
            description: s.description,
            isActive: s.isActive,
            startingBalance: s.startingBalance,
            currentBalance: s.currentBalance,
            totalPnL: s.stats.totalPnL,
            pnlPercent: ((s.currentBalance - s.startingBalance) / s.startingBalance) * 100,
            settings: s.settings,
            stats: {
                ...s.stats,
                winRate: s.stats.totalTrades > 0 ? (s.stats.wins / s.stats.totalTrades) * 100 : 0
            },
            positions: s.positions,
            recentTrades: s.trades.slice(0, 5)
        }));

        // Sort by P/L descending
        strategies.sort((a, b) => b.totalPnL - a.totalPnL);

        return {
            count: strategies.length,
            activeCount: strategies.filter(s => s.isActive).length,
            strategies
        };
    }

    // Reset a strategy's balance and stats
    resetStrategy(id) {
        const strategy = this.strategies[id];
        if (!strategy) throw new Error(`Strategy ${id} not found`);

        strategy.currentBalance = strategy.startingBalance;
        strategy.stats = {
            totalTrades: 0,
            wins: 0,
            losses: 0,
            totalPnL: 0,
            bestTrade: 0,
            worstTrade: 0,
            winStreak: 0,
            loseStreak: 0,
            currentStreak: 0,
            maxDrawdown: 0,
            peakBalance: strategy.startingBalance
        };
        strategy.positions = [];
        strategy.trades = [];

        this.saveStrategies();
        console.log(`🔄 Reset strategy: ${strategy.name}`);
        return strategy;
    }

    // Create default strategies for comparison
    createDefaultStrategies() {
        if (Object.keys(this.strategies).length > 0) {
            console.log('Strategies already exist, skipping defaults');
            return;
        }

        // Strategy 1: Conservative
        this.createStrategy({
            id: 'conservative',
            name: 'Conservative',
            description: 'Low risk - smaller targets, tight stops',
            symbols: ['SPY'],
            takeProfitPercent: 0.15,
            stopLossPercent: 0.20,
            tradingAmount: 100,
            optionType: 'both'
        });

        // Strategy 2: Balanced
        this.createStrategy({
            id: 'balanced',
            name: 'Balanced',
            description: 'Medium risk - standard settings',
            symbols: ['SPY', 'QQQ'],
            takeProfitPercent: 0.25,
            stopLossPercent: 0.40,
            tradingAmount: 100,
            optionType: 'both'
        });

        // Strategy 3: Aggressive
        this.createStrategy({
            id: 'aggressive',
            name: 'Aggressive',
            description: 'High risk - bigger targets, wider stops',
            symbols: ['SPY', 'QQQ'],
            takeProfitPercent: 0.40,
            stopLossPercent: 0.60,
            tradingAmount: 150,
            optionType: 'both'
        });

        // Strategy 4: Calls Only
        this.createStrategy({
            id: 'calls_only',
            name: 'Calls Only',
            description: 'Bullish bias - only buys calls',
            symbols: ['SPY'],
            takeProfitPercent: 0.25,
            stopLossPercent: 0.35,
            tradingAmount: 100,
            optionType: 'call'
        });

        // Strategy 5: Puts Only
        this.createStrategy({
            id: 'puts_only',
            name: 'Puts Only',
            description: 'Bearish bias - only buys puts',
            symbols: ['SPY'],
            takeProfitPercent: 0.25,
            stopLossPercent: 0.35,
            tradingAmount: 100,
            optionType: 'put'
        });

        // Strategy 6: Scalper
        this.createStrategy({
            id: 'scalper',
            name: 'Scalper',
            description: 'Quick trades - tight TP/SL for fast exits',
            symbols: ['SPY'],
            takeProfitPercent: 0.10,
            stopLossPercent: 0.15,
            tradingAmount: 150,
            optionType: 'both'
        });

        // Strategy 7: Momentum
        this.createStrategy({
            id: 'momentum',
            name: 'Momentum',
            description: 'Larger positions - ride the trend',
            symbols: ['SPY', 'QQQ'],
            takeProfitPercent: 0.35,
            stopLossPercent: 0.45,
            tradingAmount: 200,
            optionType: 'both'
        });

        // Strategy 8: Tech Focus
        this.createStrategy({
            id: 'tech_focus',
            name: 'Tech Focus',
            description: 'QQQ only - tech sector exposure',
            symbols: ['QQQ'],
            takeProfitPercent: 0.30,
            stopLossPercent: 0.40,
            tradingAmount: 100,
            optionType: 'both'
        });

        console.log('✅ Created 8 default strategies for comparison');
    }
}

// Singleton instance
let instance = null;

function getStrategyManager(options) {
    if (!instance) {
        instance = new StrategyManager(options);
    }
    return instance;
}

module.exports = { StrategyManager, getStrategyManager };
