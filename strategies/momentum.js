/**
 * Momentum Strategy
 * Replicates the current trading bot logic for backtesting
 */

/**
 * Current Bot Strategy (from server.js)
 * - Buy calls on positive momentum (>0.03%)
 * - Buy puts on negative momentum (<-0.03%)
 * - Take profit at 20%
 * - Stop loss at 50%
 */
function currentMomentumStrategy(bar, features, positions, index, allBars) {
    // Skip if not enough data
    if (!features || features.momentum5 === null || features.rsi14 === null) {
        return null;
    }

    // Don't trade if we have a position (single position strategy)
    if (positions.length > 0) {
        return null;
    }

    const momentum = features.momentum5;
    const rsi = features.rsi14;

    // Aggressive momentum thresholds (matching server.js)
    const momentumThreshold = 0.03;

    // BUY signal (long)
    if (momentum > momentumThreshold && features.isGreen === 1) {
        return { action: 'BUY', symbol: 'SPY', direction: 'long' };
    }

    // SELL signal (short)
    // Note: In real options trading this would be buying puts
    if (momentum < -momentumThreshold && features.isGreen === 0) {
        return { action: 'BUY', symbol: 'SPY', direction: 'short' };
    }

    return null;
}

/**
 * Conservative Momentum Strategy
 * - Requires stronger momentum signal
 * - RSI confirmation
 * - Volume confirmation
 */
function conservativeMomentumStrategy(bar, features, positions, index, allBars) {
    if (!features || features.momentum5 === null || features.rsi14 === null) {
        return null;
    }

    if (positions.length > 0) return null;

    const momentum = features.momentum5;
    const rsi = features.rsi14;
    const volumeRatio = features.volumeRatio;

    // Stronger thresholds
    const momentumThreshold = 0.5;  // 0.5% momentum
    const volumeThreshold = 1.2;     // 20% above average volume

    // BUY: Strong positive momentum + not overbought + volume confirmation
    if (momentum > momentumThreshold && rsi < 65 && volumeRatio > volumeThreshold) {
        return { action: 'BUY', symbol: 'SPY', direction: 'long' };
    }

    // SHORT: Strong negative momentum + not oversold + volume confirmation
    if (momentum < -momentumThreshold && rsi > 35 && volumeRatio > volumeThreshold) {
        return { action: 'BUY', symbol: 'SPY', direction: 'short' };
    }

    return null;
}

/**
 * RSI Mean Reversion Strategy
 * - Buy when RSI oversold (<30)
 * - Sell when RSI overbought (>70)
 */
function rsiMeanReversionStrategy(bar, features, positions, index, allBars) {
    if (!features || features.rsi14 === null) return null;
    if (positions.length > 0) return null;

    const rsi = features.rsi14;

    if (rsi < 30) {
        return { action: 'BUY', symbol: 'SPY', direction: 'long' };
    }

    if (rsi > 70) {
        return { action: 'BUY', symbol: 'SPY', direction: 'short' };
    }

    return null;
}

/**
 * Bollinger Band Bounce Strategy
 * - Buy when price touches lower band
 * - Sell when price touches upper band
 */
function bollingerBounceStrategy(bar, features, positions, index, allBars) {
    if (!features || features.bbPosition === null) return null;
    if (positions.length > 0) return null;

    const bbPos = features.bbPosition; // 0 = lower band, 1 = upper band

    // Buy near lower band
    if (bbPos < 0.1) {
        return { action: 'BUY', symbol: 'SPY', direction: 'long' };
    }

    // Short near upper band
    if (bbPos > 0.9) {
        return { action: 'BUY', symbol: 'SPY', direction: 'short' };
    }

    return null;
}

/**
 * MACD Crossover Strategy
 * - Buy when MACD crosses above signal
 * - Sell when MACD crosses below signal
 */
function macdCrossoverStrategy(bar, features, positions, index, allBars) {
    if (!features || features.macdHistogram === null || index < 1) return null;

    // Get previous bar's features
    const prevBar = allBars[index - 1];
    const prevFeatures = require('../lib/feature-engine').calculateFeatures([prevBar])[0];

    if (!prevFeatures || prevFeatures.macdHistogram === null) return null;

    const currentHist = features.macdHistogram;
    const prevHist = prevFeatures.macdHistogram;

    // Check for crossover
    if (positions.length === 0) {
        // Bullish crossover
        if (prevHist < 0 && currentHist > 0) {
            return { action: 'BUY', symbol: 'SPY', direction: 'long' };
        }

        // Bearish crossover
        if (prevHist > 0 && currentHist < 0) {
            return { action: 'BUY', symbol: 'SPY', direction: 'short' };
        }
    }

    return null;
}

/**
 * Combined Multi-Signal Strategy
 * - Requires agreement from multiple indicators
 */
function multiSignalStrategy(bar, features, positions, index, allBars) {
    if (!features || features.momentum5 === null || features.rsi14 === null) {
        return null;
    }
    if (positions.length > 0) return null;

    let bullishSignals = 0;
    let bearishSignals = 0;

    // Momentum
    if (features.momentum5 > 0.3) bullishSignals++;
    if (features.momentum5 < -0.3) bearishSignals++;

    // RSI
    if (features.rsi14 < 40) bullishSignals++;  // Oversold = bullish
    if (features.rsi14 > 60) bearishSignals++; // Overbought = bearish

    // MACD
    if (features.macdHistogram && features.macdHistogram > 0) bullishSignals++;
    if (features.macdHistogram && features.macdHistogram < 0) bearishSignals++;

    // Bollinger
    if (features.bbPosition && features.bbPosition < 0.3) bullishSignals++;
    if (features.bbPosition && features.bbPosition > 0.7) bearishSignals++;

    // Price vs SMA
    if (features.closeVsSma20 && features.closeVsSma20 > 0.5) bullishSignals++;
    if (features.closeVsSma20 && features.closeVsSma20 < -0.5) bearishSignals++;

    // Require 3+ signals
    if (bullishSignals >= 3 && bearishSignals < 2) {
        return { action: 'BUY', symbol: 'SPY', direction: 'long' };
    }

    if (bearishSignals >= 3 && bullishSignals < 2) {
        return { action: 'BUY', symbol: 'SPY', direction: 'short' };
    }

    return null;
}

// Export all strategies
module.exports = {
    currentMomentumStrategy,
    conservativeMomentumStrategy,
    rsiMeanReversionStrategy,
    bollingerBounceStrategy,
    macdCrossoverStrategy,
    multiSignalStrategy
};
