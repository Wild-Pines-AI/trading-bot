/**
 * Feature Engineering Pipeline
 * Calculates technical indicators and features for ML models
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data', 'historical');
const FEATURES_DIR = path.join(__dirname, '..', 'data', 'features');

// Ensure features directory exists
if (!fs.existsSync(FEATURES_DIR)) {
    fs.mkdirSync(FEATURES_DIR, { recursive: true });
}

/**
 * Calculate Simple Moving Average
 */
function SMA(data, period) {
    const result = [];
    for (let i = 0; i < data.length; i++) {
        if (i < period - 1) {
            result.push(null);
        } else {
            const slice = data.slice(i - period + 1, i + 1);
            const sum = slice.reduce((a, b) => a + b, 0);
            result.push(sum / period);
        }
    }
    return result;
}

/**
 * Calculate Exponential Moving Average
 */
function EMA(data, period) {
    const result = [];
    const multiplier = 2 / (period + 1);

    // First EMA is SMA
    let ema = data.slice(0, period).reduce((a, b) => a + b, 0) / period;

    for (let i = 0; i < data.length; i++) {
        if (i < period - 1) {
            result.push(null);
        } else if (i === period - 1) {
            result.push(ema);
        } else {
            ema = (data[i] - ema) * multiplier + ema;
            result.push(ema);
        }
    }
    return result;
}

/**
 * Calculate RSI (Relative Strength Index)
 */
function RSI(closes, period = 14) {
    const result = [];
    const gains = [];
    const losses = [];

    for (let i = 0; i < closes.length; i++) {
        if (i === 0) {
            gains.push(0);
            losses.push(0);
            result.push(null);
            continue;
        }

        const change = closes[i] - closes[i - 1];
        gains.push(change > 0 ? change : 0);
        losses.push(change < 0 ? Math.abs(change) : 0);

        if (i < period) {
            result.push(null);
            continue;
        }

        // Calculate average gain and loss
        const avgGain = gains.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period;
        const avgLoss = losses.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0) / period;

        if (avgLoss === 0) {
            result.push(100);
        } else {
            const rs = avgGain / avgLoss;
            result.push(100 - (100 / (1 + rs)));
        }
    }
    return result;
}

/**
 * Calculate MACD (Moving Average Convergence Divergence)
 */
function MACD(closes, fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
    const emaFast = EMA(closes, fastPeriod);
    const emaSlow = EMA(closes, slowPeriod);

    const macdLine = [];
    for (let i = 0; i < closes.length; i++) {
        if (emaFast[i] === null || emaSlow[i] === null) {
            macdLine.push(null);
        } else {
            macdLine.push(emaFast[i] - emaSlow[i]);
        }
    }

    // Signal line is EMA of MACD line
    const validMacd = macdLine.filter(v => v !== null);
    const signalLine = EMA(validMacd, signalPeriod);

    // Pad signal line to match original length
    const paddedSignal = new Array(macdLine.length - validMacd.length).fill(null).concat(signalLine);

    // Histogram
    const histogram = macdLine.map((m, i) => {
        if (m === null || paddedSignal[i] === null) return null;
        return m - paddedSignal[i];
    });

    return { macdLine, signalLine: paddedSignal, histogram };
}

/**
 * Calculate Bollinger Bands
 */
function BollingerBands(closes, period = 20, stdDev = 2) {
    const sma = SMA(closes, period);
    const upper = [];
    const lower = [];

    for (let i = 0; i < closes.length; i++) {
        if (i < period - 1) {
            upper.push(null);
            lower.push(null);
            continue;
        }

        const slice = closes.slice(i - period + 1, i + 1);
        const mean = sma[i];
        const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
        const std = Math.sqrt(variance);

        upper.push(mean + stdDev * std);
        lower.push(mean - stdDev * std);
    }

    return { middle: sma, upper, lower };
}

/**
 * Calculate ATR (Average True Range)
 */
function ATR(highs, lows, closes, period = 14) {
    const trueRanges = [];

    for (let i = 0; i < closes.length; i++) {
        if (i === 0) {
            trueRanges.push(highs[i] - lows[i]);
        } else {
            const tr = Math.max(
                highs[i] - lows[i],
                Math.abs(highs[i] - closes[i - 1]),
                Math.abs(lows[i] - closes[i - 1])
            );
            trueRanges.push(tr);
        }
    }

    return SMA(trueRanges, period);
}

/**
 * Calculate Volume Profile features
 */
function VolumeProfile(volumes, period = 20) {
    const avgVolume = SMA(volumes, period);
    const volumeRatio = volumes.map((v, i) => {
        if (avgVolume[i] === null || avgVolume[i] === 0) return null;
        return v / avgVolume[i];
    });

    return { avgVolume, volumeRatio };
}

/**
 * Calculate momentum (rate of change)
 */
function Momentum(closes, period = 10) {
    const result = [];
    for (let i = 0; i < closes.length; i++) {
        if (i < period) {
            result.push(null);
        } else {
            const change = ((closes[i] - closes[i - period]) / closes[i - period]) * 100;
            result.push(change);
        }
    }
    return result;
}

/**
 * Calculate all features for a dataset
 */
function calculateFeatures(bars) {
    const closes = bars.map(b => b.c);
    const highs = bars.map(b => b.h);
    const lows = bars.map(b => b.l);
    const volumes = bars.map(b => b.v);

    // Calculate all indicators
    const sma5 = SMA(closes, 5);
    const sma10 = SMA(closes, 10);
    const sma20 = SMA(closes, 20);
    const sma50 = SMA(closes, 50);
    const sma200 = SMA(closes, 200);

    const rsi14 = RSI(closes, 14);
    const { macdLine, signalLine, histogram } = MACD(closes);
    const { middle: bbMiddle, upper: bbUpper, lower: bbLower } = BollingerBands(closes, 20, 2);
    const atr14 = ATR(highs, lows, closes, 14);
    const { avgVolume, volumeRatio } = VolumeProfile(volumes, 20);

    const momentum5 = Momentum(closes, 5);
    const momentum10 = Momentum(closes, 10);

    // Build feature dataset
    const features = bars.map((bar, i) => {
        const timestamp = new Date(bar.t);

        return {
            // Original data
            timestamp: bar.t,
            open: bar.o,
            high: bar.h,
            low: bar.l,
            close: bar.c,
            volume: bar.v,

            // Moving averages
            sma5: sma5[i],
            sma10: sma10[i],
            sma20: sma20[i],
            sma50: sma50[i],
            sma200: sma200[i],

            // Price relative to MAs
            closeVsSma20: sma20[i] ? ((bar.c - sma20[i]) / sma20[i]) * 100 : null,
            closeVsSma50: sma50[i] ? ((bar.c - sma50[i]) / sma50[i]) * 100 : null,

            // RSI
            rsi14: rsi14[i],

            // MACD
            macd: macdLine[i],
            macdSignal: signalLine[i],
            macdHistogram: histogram[i],

            // Bollinger Bands
            bbMiddle: bbMiddle[i],
            bbUpper: bbUpper[i],
            bbLower: bbLower[i],
            bbPosition: bbUpper[i] && bbLower[i] ?
                (bar.c - bbLower[i]) / (bbUpper[i] - bbLower[i]) : null,

            // Volatility
            atr14: atr14[i],
            atrPercent: atr14[i] ? (atr14[i] / bar.c) * 100 : null,

            // Volume
            avgVolume20: avgVolume[i],
            volumeRatio: volumeRatio[i],

            // Momentum
            momentum5: momentum5[i],
            momentum10: momentum10[i],

            // Time features (for intraday)
            hour: timestamp.getUTCHours(),
            minute: timestamp.getUTCMinutes(),
            dayOfWeek: timestamp.getUTCDay(),

            // Price action
            bodySize: Math.abs(bar.c - bar.o),
            upperWick: bar.h - Math.max(bar.o, bar.c),
            lowerWick: Math.min(bar.o, bar.c) - bar.l,
            isGreen: bar.c > bar.o ? 1 : 0
        };
    });

    return features;
}

/**
 * Generate labels for supervised learning
 * Labels: 1 = BUY (price goes up), -1 = SELL (price goes down), 0 = HOLD
 */
function generateLabels(bars, lookForward = 5, threshold = 0.002) {
    const labels = [];

    for (let i = 0; i < bars.length; i++) {
        if (i >= bars.length - lookForward) {
            labels.push(0); // Can't calculate, use HOLD
            continue;
        }

        const currentPrice = bars[i].c;
        const futurePrice = bars[i + lookForward].c;
        const change = (futurePrice - currentPrice) / currentPrice;

        if (change > threshold) {
            labels.push(1);  // BUY
        } else if (change < -threshold) {
            labels.push(-1); // SELL
        } else {
            labels.push(0);  // HOLD
        }
    }

    return labels;
}

/**
 * Load bars and calculate features
 */
function processSymbol(symbol, timeframe) {
    const filepath = path.join(DATA_DIR, `${symbol}_${timeframe}.json`);

    if (!fs.existsSync(filepath)) {
        console.error(`Data file not found: ${filepath}`);
        return null;
    }

    console.log(`Processing ${symbol} ${timeframe}...`);
    const data = JSON.parse(fs.readFileSync(filepath, 'utf8'));
    const features = calculateFeatures(data.bars);
    const labels = generateLabels(data.bars, 5, 0.002);

    // Combine features and labels
    const dataset = features.map((f, i) => ({
        ...f,
        label: labels[i]
    }));

    // Save to features directory
    const outputPath = path.join(FEATURES_DIR, `${symbol}_${timeframe}_features.json`);
    fs.writeFileSync(outputPath, JSON.stringify({
        symbol,
        timeframe,
        count: dataset.length,
        createdAt: new Date().toISOString(),
        features: dataset
    }, null, 2));

    console.log(`  Saved ${dataset.length} feature rows to ${symbol}_${timeframe}_features.json`);

    // Also save as CSV for easy viewing
    const csvPath = path.join(FEATURES_DIR, `${symbol}_${timeframe}_features.csv`);
    const headers = Object.keys(dataset[0]).join(',');
    const rows = dataset.map(row => Object.values(row).join(','));
    fs.writeFileSync(csvPath, headers + '\n' + rows.join('\n'));
    console.log(`  Saved CSV to ${symbol}_${timeframe}_features.csv`);

    return dataset;
}

/**
 * Get statistics about the dataset
 */
function getDatasetStats(dataset) {
    const labels = dataset.map(d => d.label);
    const buyCount = labels.filter(l => l === 1).length;
    const sellCount = labels.filter(l => l === -1).length;
    const holdCount = labels.filter(l => l === 0).length;

    return {
        total: dataset.length,
        buy: buyCount,
        sell: sellCount,
        hold: holdCount,
        buyPct: ((buyCount / dataset.length) * 100).toFixed(1) + '%',
        sellPct: ((sellCount / dataset.length) * 100).toFixed(1) + '%',
        holdPct: ((holdCount / dataset.length) * 100).toFixed(1) + '%'
    };
}

// Export
module.exports = {
    SMA,
    EMA,
    RSI,
    MACD,
    BollingerBands,
    ATR,
    VolumeProfile,
    Momentum,
    calculateFeatures,
    generateLabels,
    processSymbol,
    getDatasetStats,
    FEATURES_DIR
};

// Run if called directly
if (require.main === module) {
    console.log('\n========================================');
    console.log('Feature Engineering Pipeline');
    console.log('========================================\n');

    const symbols = ['SPY', 'QQQ'];
    const timeframes = ['1Day', '1Min'];

    for (const symbol of symbols) {
        for (const timeframe of timeframes) {
            const dataset = processSymbol(symbol, timeframe);
            if (dataset) {
                const stats = getDatasetStats(dataset);
                console.log(`  Stats: ${JSON.stringify(stats)}`);
            }
        }
    }

    console.log('\nFeature engineering complete!');
}
