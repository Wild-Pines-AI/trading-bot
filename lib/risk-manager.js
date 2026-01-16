/**
 * Risk Manager Module
 * Handles position sizing, circuit breakers, and risk controls
 */

class RiskManager {
    constructor(config = {}) {
        // Position sizing config
        this.maxRiskPerTrade = config.maxRiskPerTrade || 0.02; // 2% of account
        this.maxPositionSize = config.maxPositionSize || 0.10; // 10% of account
        this.basePositionSize = config.basePositionSize || 500; // Fixed dollar amount
        this.useVolatilityAdjustment = config.useVolatilityAdjustment || true;
        this.useKellyCriterion = config.useKellyCriterion || false;

        // Circuit breaker config
        this.dailyLossLimit = config.dailyLossLimit || 0.05; // 5% daily loss limit
        this.maxConsecutiveLosses = config.maxConsecutiveLosses || 3;
        this.maxDrawdown = config.maxDrawdown || 0.15; // 15% max drawdown
        this.positionTimeoutMinutes = config.positionTimeoutMinutes || 45; // Close positions 45 min before market close

        // Market regime config
        this.highVixThreshold = config.highVixThreshold || 25;
        this.lowVixThreshold = config.lowVixThreshold || 15;
        this.extremeVixThreshold = config.extremeVixThreshold || 35;

        // Stop loss config
        this.useTrailingStop = config.useTrailingStop || false;
        this.trailingStopPercent = config.trailingStopPercent || 0.30; // 30% trailing
        this.breakEvenAfterProfit = config.breakEvenAfterProfit || 0.10; // Move to break-even after 10% profit
        this.timeBasedStopMinutes = config.timeBasedStopMinutes || 0; // 0 = disabled

        // State tracking
        this.dailyStartingBalance = null;
        this.dailyPnL = 0;
        this.consecutiveLosses = 0;
        this.peakEquity = null;
        this.currentDrawdown = 0;
        this.tradingPaused = false;
        this.pauseReason = null;
        this.tradeHistory = [];
        this.positionHighWaterMarks = {}; // Track highest price for trailing stops

        // Market regime
        this.currentVix = null;
        this.marketRegime = 'NORMAL';

        // Statistics for Kelly criterion
        this.winRate = 0.50;
        this.avgWin = 0;
        this.avgLoss = 0;
    }

    /**
     * Initialize daily tracking
     */
    initializeDay(accountBalance) {
        this.dailyStartingBalance = accountBalance;
        this.dailyPnL = 0;
        this.tradingPaused = false;
        this.pauseReason = null;

        if (this.peakEquity === null || accountBalance > this.peakEquity) {
            this.peakEquity = accountBalance;
        }

        console.log(`📊 Risk Manager initialized for day. Starting balance: $${accountBalance.toFixed(2)}`);
        return this;
    }

    /**
     * Update VIX and market regime
     */
    updateMarketRegime(vixValue) {
        this.currentVix = vixValue;

        if (vixValue >= this.extremeVixThreshold) {
            this.marketRegime = 'EXTREME_VOLATILITY';
        } else if (vixValue >= this.highVixThreshold) {
            this.marketRegime = 'HIGH_VOLATILITY';
        } else if (vixValue <= this.lowVixThreshold) {
            this.marketRegime = 'LOW_VOLATILITY';
        } else {
            this.marketRegime = 'NORMAL';
        }

        return this.marketRegime;
    }

    /**
     * Get regime-adjusted parameters
     */
    getRegimeAdjustments() {
        switch (this.marketRegime) {
            case 'EXTREME_VOLATILITY':
                return {
                    positionSizeMultiplier: 0.25, // 25% of normal size
                    takeProfitMultiplier: 1.5,    // Larger targets
                    stopLossMultiplier: 1.5,      // Wider stops
                    tradingAllowed: false,        // Don't trade in extreme conditions
                    reason: 'VIX above extreme threshold'
                };
            case 'HIGH_VOLATILITY':
                return {
                    positionSizeMultiplier: 0.50, // 50% of normal size
                    takeProfitMultiplier: 1.25,
                    stopLossMultiplier: 1.25,
                    tradingAllowed: true,
                    reason: 'Reduced size due to high VIX'
                };
            case 'LOW_VOLATILITY':
                return {
                    positionSizeMultiplier: 1.25, // Slightly larger in calm markets
                    takeProfitMultiplier: 0.75,   // Tighter targets
                    stopLossMultiplier: 0.75,     // Tighter stops
                    tradingAllowed: true,
                    reason: 'Increased size due to low VIX'
                };
            default:
                return {
                    positionSizeMultiplier: 1.0,
                    takeProfitMultiplier: 1.0,
                    stopLossMultiplier: 1.0,
                    tradingAllowed: true,
                    reason: 'Normal market conditions'
                };
        }
    }

    /**
     * Calculate position size based on risk parameters
     */
    calculatePositionSize(accountBalance, atrPercent = null) {
        let size = this.basePositionSize;

        // Percentage-based sizing
        const percentageSize = accountBalance * this.maxRiskPerTrade;
        size = Math.min(size, percentageSize);

        // Volatility adjustment (reduce size when volatility is high)
        if (this.useVolatilityAdjustment && atrPercent) {
            // Normal ATR is around 1-2%, reduce size if higher
            const normalAtr = 1.5;
            const volatilityRatio = normalAtr / Math.max(atrPercent, 0.5);
            const volatilityMultiplier = Math.min(1.5, Math.max(0.5, volatilityRatio));
            size *= volatilityMultiplier;
        }

        // Regime adjustment
        const regimeAdjustments = this.getRegimeAdjustments();
        size *= regimeAdjustments.positionSizeMultiplier;

        // Win/loss streak adjustment
        if (this.consecutiveLosses > 0) {
            // Reduce size after losses
            const lossReduction = Math.pow(0.75, this.consecutiveLosses);
            size *= lossReduction;
        }

        // Kelly criterion (optional, conservative implementation)
        if (this.useKellyCriterion && this.tradeHistory.length >= 20) {
            const kellySize = this.calculateKellySize(accountBalance);
            size = Math.min(size, kellySize);
        }

        // Enforce maximum position size
        size = Math.min(size, accountBalance * this.maxPositionSize);

        // Round to nearest dollar
        size = Math.round(size);

        return {
            size,
            regime: this.marketRegime,
            adjustments: regimeAdjustments
        };
    }

    /**
     * Calculate Kelly criterion position size
     */
    calculateKellySize(accountBalance) {
        if (this.avgLoss === 0) return this.basePositionSize;

        // Kelly formula: f* = (bp - q) / b
        // where b = odds (avgWin/avgLoss), p = win rate, q = 1 - p
        const b = this.avgWin / this.avgLoss;
        const p = this.winRate;
        const q = 1 - p;

        let kellyFraction = (b * p - q) / b;

        // Use half-Kelly for safety
        kellyFraction *= 0.5;

        // Clamp to reasonable bounds
        kellyFraction = Math.min(0.25, Math.max(0, kellyFraction));

        return accountBalance * kellyFraction;
    }

    /**
     * Check if trading is allowed (circuit breaker check)
     */
    canTrade(currentBalance, currentTime = new Date()) {
        const checks = [];

        // Check if manually paused
        if (this.tradingPaused) {
            return {
                allowed: false,
                reason: this.pauseReason || 'Trading manually paused',
                checks
            };
        }

        // Daily loss limit check
        if (this.dailyStartingBalance) {
            this.dailyPnL = currentBalance - this.dailyStartingBalance;
            const dailyLossPercent = -this.dailyPnL / this.dailyStartingBalance;

            checks.push({
                name: 'Daily Loss Limit',
                value: dailyLossPercent,
                threshold: this.dailyLossLimit,
                passed: dailyLossPercent < this.dailyLossLimit
            });

            if (dailyLossPercent >= this.dailyLossLimit) {
                this.tradingPaused = true;
                this.pauseReason = `Daily loss limit hit: ${(dailyLossPercent * 100).toFixed(1)}%`;
                return {
                    allowed: false,
                    reason: this.pauseReason,
                    checks
                };
            }
        }

        // Consecutive losses check
        checks.push({
            name: 'Consecutive Losses',
            value: this.consecutiveLosses,
            threshold: this.maxConsecutiveLosses,
            passed: this.consecutiveLosses < this.maxConsecutiveLosses
        });

        if (this.consecutiveLosses >= this.maxConsecutiveLosses) {
            this.tradingPaused = true;
            this.pauseReason = `${this.consecutiveLosses} consecutive losses - pausing`;
            return {
                allowed: false,
                reason: this.pauseReason,
                checks
            };
        }

        // Max drawdown check
        if (this.peakEquity) {
            this.currentDrawdown = (this.peakEquity - currentBalance) / this.peakEquity;

            checks.push({
                name: 'Max Drawdown',
                value: this.currentDrawdown,
                threshold: this.maxDrawdown,
                passed: this.currentDrawdown < this.maxDrawdown
            });

            if (this.currentDrawdown >= this.maxDrawdown) {
                this.tradingPaused = true;
                this.pauseReason = `Max drawdown hit: ${(this.currentDrawdown * 100).toFixed(1)}%`;
                return {
                    allowed: false,
                    reason: this.pauseReason,
                    checks
                };
            }
        }

        // Position timeout check (don't open new positions close to market close)
        if (this.positionTimeoutMinutes > 0) {
            const marketClose = new Date(currentTime);
            marketClose.setHours(16, 0, 0, 0); // 4 PM ET

            const minutesToClose = (marketClose - currentTime) / (1000 * 60);

            checks.push({
                name: 'Position Timeout',
                value: minutesToClose,
                threshold: this.positionTimeoutMinutes,
                passed: minutesToClose > this.positionTimeoutMinutes
            });

            if (minutesToClose <= this.positionTimeoutMinutes) {
                return {
                    allowed: false,
                    reason: `Too close to market close (${Math.round(minutesToClose)} minutes)`,
                    checks
                };
            }
        }

        // Market regime check
        const regimeAdjustments = this.getRegimeAdjustments();
        checks.push({
            name: 'Market Regime',
            value: this.marketRegime,
            threshold: 'NORMAL/HIGH_VOL/LOW_VOL',
            passed: regimeAdjustments.tradingAllowed
        });

        if (!regimeAdjustments.tradingAllowed) {
            return {
                allowed: false,
                reason: regimeAdjustments.reason,
                checks
            };
        }

        return {
            allowed: true,
            reason: 'All checks passed',
            checks
        };
    }

    /**
     * Record a completed trade
     */
    recordTrade(trade) {
        this.tradeHistory.push({
            ...trade,
            timestamp: new Date()
        });

        // Update win/loss streak
        if (trade.pnl > 0) {
            this.consecutiveLosses = 0;
        } else if (trade.pnl < 0) {
            this.consecutiveLosses++;
        }

        // Update peak equity
        if (trade.accountBalance && trade.accountBalance > this.peakEquity) {
            this.peakEquity = trade.accountBalance;
        }

        // Update statistics
        this.updateStatistics();

        return this;
    }

    /**
     * Update trading statistics for Kelly criterion
     */
    updateStatistics() {
        const recentTrades = this.tradeHistory.slice(-50); // Last 50 trades

        if (recentTrades.length < 5) return;

        const wins = recentTrades.filter(t => t.pnl > 0);
        const losses = recentTrades.filter(t => t.pnl < 0);

        this.winRate = wins.length / recentTrades.length;

        if (wins.length > 0) {
            this.avgWin = wins.reduce((sum, t) => sum + t.pnl, 0) / wins.length;
        }

        if (losses.length > 0) {
            this.avgLoss = Math.abs(losses.reduce((sum, t) => sum + t.pnl, 0) / losses.length);
        }
    }

    /**
     * Calculate stop loss price with optional trailing
     */
    calculateStopLoss(entryPrice, currentPrice, positionId, stopLossPercent = 0.50) {
        const regimeAdjustments = this.getRegimeAdjustments();
        const adjustedStopPercent = stopLossPercent * regimeAdjustments.stopLossMultiplier;

        // Basic stop loss
        let stopPrice = entryPrice * (1 - adjustedStopPercent);

        // Trailing stop logic
        if (this.useTrailingStop) {
            // Track high water mark
            if (!this.positionHighWaterMarks[positionId] || currentPrice > this.positionHighWaterMarks[positionId]) {
                this.positionHighWaterMarks[positionId] = currentPrice;
            }

            const highWaterMark = this.positionHighWaterMarks[positionId];
            const trailingStop = highWaterMark * (1 - this.trailingStopPercent);

            // Use the higher of trailing stop or fixed stop
            stopPrice = Math.max(stopPrice, trailingStop);
        }

        // Break-even stop after profit threshold
        const profitPercent = (currentPrice - entryPrice) / entryPrice;
        if (profitPercent >= this.breakEvenAfterProfit) {
            // Move stop to entry price (break-even)
            stopPrice = Math.max(stopPrice, entryPrice * 1.01); // Slight buffer
        }

        return {
            stopPrice,
            adjustedStopPercent,
            isTrailing: this.useTrailingStop,
            isBreakEven: profitPercent >= this.breakEvenAfterProfit
        };
    }

    /**
     * Calculate take profit price
     */
    calculateTakeProfit(entryPrice, takeProfitPercent = 0.20) {
        const regimeAdjustments = this.getRegimeAdjustments();
        const adjustedTakeProfitPercent = takeProfitPercent * regimeAdjustments.takeProfitMultiplier;

        return {
            takeProfitPrice: entryPrice * (1 + adjustedTakeProfitPercent),
            adjustedTakeProfitPercent
        };
    }

    /**
     * Check if position should be closed based on time
     */
    shouldCloseOnTime(positionOpenTime, currentTime = new Date()) {
        if (this.timeBasedStopMinutes <= 0) {
            return { shouldClose: false };
        }

        const minutesOpen = (currentTime - positionOpenTime) / (1000 * 60);

        if (minutesOpen >= this.timeBasedStopMinutes) {
            return {
                shouldClose: true,
                reason: `Position open for ${Math.round(minutesOpen)} minutes (limit: ${this.timeBasedStopMinutes})`
            };
        }

        return { shouldClose: false };
    }

    /**
     * Manually pause trading
     */
    pauseTrading(reason = 'Manually paused') {
        this.tradingPaused = true;
        this.pauseReason = reason;
        console.log(`⏸️ Trading paused: ${reason}`);
        return this;
    }

    /**
     * Resume trading
     */
    resumeTrading() {
        this.tradingPaused = false;
        this.pauseReason = null;
        this.consecutiveLosses = 0; // Reset consecutive losses on manual resume
        console.log('▶️ Trading resumed');
        return this;
    }

    /**
     * Get current risk status
     */
    getStatus() {
        return {
            tradingPaused: this.tradingPaused,
            pauseReason: this.pauseReason,
            dailyPnL: this.dailyPnL,
            dailyPnLPercent: this.dailyStartingBalance ? (this.dailyPnL / this.dailyStartingBalance) * 100 : 0,
            consecutiveLosses: this.consecutiveLosses,
            currentDrawdown: this.currentDrawdown * 100,
            peakEquity: this.peakEquity,
            marketRegime: this.marketRegime,
            currentVix: this.currentVix,
            winRate: this.winRate * 100,
            avgWin: this.avgWin,
            avgLoss: this.avgLoss,
            totalTrades: this.tradeHistory.length
        };
    }

    /**
     * Get risk status for dashboard
     */
    getDashboardData() {
        const status = this.getStatus();
        const regimeAdjustments = this.getRegimeAdjustments();

        return {
            ...status,
            regimeAdjustments,
            circuitBreakers: {
                dailyLossLimit: this.dailyLossLimit * 100,
                maxConsecutiveLosses: this.maxConsecutiveLosses,
                maxDrawdown: this.maxDrawdown * 100,
                positionTimeoutMinutes: this.positionTimeoutMinutes
            },
            config: {
                useTrailingStop: this.useTrailingStop,
                trailingStopPercent: this.trailingStopPercent * 100,
                breakEvenAfterProfit: this.breakEvenAfterProfit * 100,
                useKellyCriterion: this.useKellyCriterion
            }
        };
    }
}

// Export singleton pattern
let riskManagerInstance = null;

function getRiskManager(config) {
    if (!riskManagerInstance) {
        riskManagerInstance = new RiskManager(config);
    }
    return riskManagerInstance;
}

function resetRiskManager(config) {
    riskManagerInstance = new RiskManager(config);
    return riskManagerInstance;
}

module.exports = {
    RiskManager,
    getRiskManager,
    resetRiskManager
};
