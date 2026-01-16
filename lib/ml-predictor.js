/**
 * ML Predictor Module
 * Integrates Python ML models with the trading bot
 */

const { spawn } = require('child_process');
const path = require('path');

const PYTHON_SCRIPT = path.join(__dirname, '..', 'ml', 'predict.py');

/**
 * Call Python ML script
 */
function callPython(input) {
    return new Promise((resolve, reject) => {
        const inputJson = JSON.stringify(input);
        const python = spawn('python', [PYTHON_SCRIPT, inputJson]);

        let stdout = '';
        let stderr = '';

        python.stdout.on('data', (data) => {
            stdout += data.toString();
        });

        python.stderr.on('data', (data) => {
            stderr += data.toString();
        });

        python.on('close', (code) => {
            if (code !== 0) {
                reject(new Error(`Python error: ${stderr}`));
            } else {
                try {
                    resolve(JSON.parse(stdout));
                } catch (e) {
                    reject(new Error(`Parse error: ${stdout}`));
                }
            }
        });

        python.on('error', (err) => {
            reject(err);
        });
    });
}

/**
 * Check ML system health
 */
async function checkHealth() {
    try {
        const result = await callPython({ action: 'health' });
        return result;
    } catch (error) {
        return { status: 'error', error: error.message };
    }
}

/**
 * Get ML prediction for features
 */
async function predict(features, model = 'signal_filter') {
    try {
        const result = await callPython({
            action: 'predict',
            model: model,
            features: features
        });
        return result;
    } catch (error) {
        console.error('ML prediction error:', error.message);
        return { error: error.message };
    }
}

/**
 * Analyze a trading signal
 */
async function analyzeSignal(features, signalType) {
    try {
        const result = await callPython({
            action: 'analyze',
            features: features,
            signal: signalType
        });
        return result;
    } catch (error) {
        console.error('ML analyze error:', error.message);
        return { recommendation: 'UNKNOWN', confidence: 0, error: error.message };
    }
}

/**
 * Extract features from bar data for ML
 */
function extractFeatures(bar, indicators) {
    return {
        closeVsSma20: indicators.closeVsSma20 || 0,
        closeVsSma50: indicators.closeVsSma50 || 0,
        rsi14: indicators.rsi14 || 50,
        macd: indicators.macd || 0,
        macdSignal: indicators.macdSignal || 0,
        macdHistogram: indicators.macdHistogram || 0,
        bbPosition: indicators.bbPosition || 0.5,
        atrPercent: indicators.atrPercent || 1,
        volumeRatio: indicators.volumeRatio || 1,
        momentum5: indicators.momentum5 || 0,
        momentum10: indicators.momentum10 || 0,
        isGreen: bar.c > bar.o ? 1 : 0
    };
}

/**
 * Calculate indicators from price bars
 */
function calculateIndicators(bars) {
    if (bars.length < 50) {
        return null;
    }

    const closes = bars.map(b => b.c);
    const volumes = bars.map(b => b.v);

    // SMA calculations
    const sma20 = closes.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const sma50 = closes.slice(-50).reduce((a, b) => a + b, 0) / 50;
    const currentClose = closes[closes.length - 1];

    // RSI calculation (simplified)
    let gains = 0, losses = 0;
    for (let i = closes.length - 14; i < closes.length; i++) {
        const change = closes[i] - closes[i - 1];
        if (change > 0) gains += change;
        else losses -= change;
    }
    const avgGain = gains / 14;
    const avgLoss = losses / 14;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsi14 = 100 - (100 / (1 + rs));

    // MACD (12, 26, 9)
    const ema12 = calculateEMA(closes, 12);
    const ema26 = calculateEMA(closes, 26);
    const macd = ema12 - ema26;
    const macdSignal = calculateEMA([...Array(closes.length - 9).fill(0), macd], 9);
    const macdHistogram = macd - macdSignal;

    // Bollinger Bands position
    const bb20 = closes.slice(-20);
    const bbMean = bb20.reduce((a, b) => a + b, 0) / 20;
    const bbStd = Math.sqrt(bb20.reduce((sum, c) => sum + Math.pow(c - bbMean, 2), 0) / 20);
    const bbUpper = bbMean + 2 * bbStd;
    const bbLower = bbMean - 2 * bbStd;
    const bbPosition = bbUpper !== bbLower ? (currentClose - bbLower) / (bbUpper - bbLower) : 0.5;

    // ATR
    let trSum = 0;
    for (let i = closes.length - 14; i < closes.length; i++) {
        const tr = Math.max(
            bars[i].h - bars[i].l,
            Math.abs(bars[i].h - bars[i - 1].c),
            Math.abs(bars[i].l - bars[i - 1].c)
        );
        trSum += tr;
    }
    const atr14 = trSum / 14;
    const atrPercent = (atr14 / currentClose) * 100;

    // Volume ratio
    const avgVolume = volumes.slice(-20).reduce((a, b) => a + b, 0) / 20;
    const volumeRatio = avgVolume > 0 ? volumes[volumes.length - 1] / avgVolume : 1;

    // Momentum
    const momentum5 = ((currentClose - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;
    const momentum10 = ((currentClose - closes[closes.length - 11]) / closes[closes.length - 11]) * 100;

    return {
        closeVsSma20: ((currentClose - sma20) / sma20) * 100,
        closeVsSma50: ((currentClose - sma50) / sma50) * 100,
        rsi14,
        macd,
        macdSignal,
        macdHistogram,
        bbPosition,
        atrPercent,
        volumeRatio,
        momentum5,
        momentum10
    };
}

function calculateEMA(data, period) {
    const multiplier = 2 / (period + 1);
    let ema = data.slice(0, period).reduce((a, b) => a + b, 0) / period;

    for (let i = period; i < data.length; i++) {
        ema = (data[i] - ema) * multiplier + ema;
    }

    return ema;
}

/**
 * Get ML-enhanced trading signal
 * Combines traditional signals with ML filtering
 */
async function getEnhancedSignal(bars, traditionalSignal) {
    // Calculate indicators
    const indicators = calculateIndicators(bars);

    if (!indicators) {
        return {
            signal: traditionalSignal,
            mlEnhanced: false,
            reason: 'Insufficient data for ML'
        };
    }

    // If no traditional signal, just return
    if (traditionalSignal === 'HOLD') {
        return {
            signal: 'HOLD',
            mlEnhanced: false,
            reason: 'No momentum signal'
        };
    }

    // Extract features for ML
    const currentBar = bars[bars.length - 1];
    const features = extractFeatures(currentBar, indicators);

    // Get ML analysis
    const analysis = await analyzeSignal(features, traditionalSignal);

    // Combine signals
    if (analysis.recommendation === 'AVOID') {
        return {
            signal: 'HOLD',
            mlEnhanced: true,
            originalSignal: traditionalSignal,
            mlConfidence: analysis.confidence,
            reason: `ML filtered out ${traditionalSignal} (${(analysis.confidence * 100).toFixed(0)}% profitable prob)`
        };
    } else if (analysis.recommendation.startsWith('STRONG')) {
        return {
            signal: traditionalSignal,
            mlEnhanced: true,
            mlConfidence: analysis.confidence,
            strength: 'STRONG',
            reason: `ML confirms ${traditionalSignal} (${(analysis.confidence * 100).toFixed(0)}% profitable prob)`
        };
    } else {
        return {
            signal: traditionalSignal,
            mlEnhanced: true,
            mlConfidence: analysis.confidence,
            strength: 'NORMAL',
            reason: `ML allows ${traditionalSignal} (${(analysis.confidence * 100).toFixed(0)}% profitable prob)`
        };
    }
}

// Export
module.exports = {
    checkHealth,
    predict,
    analyzeSignal,
    extractFeatures,
    calculateIndicators,
    getEnhancedSignal
};

// Test if run directly
if (require.main === module) {
    async function test() {
        console.log('\n=== ML Predictor Test ===\n');

        // Check health
        console.log('Checking ML system health...');
        const health = await checkHealth();
        console.log('Health:', health);

        // Test prediction with sample features
        const sampleFeatures = {
            closeVsSma20: 0.5,
            closeVsSma50: 1.2,
            rsi14: 55,
            macd: 0.02,
            macdSignal: 0.01,
            macdHistogram: 0.01,
            bbPosition: 0.6,
            atrPercent: 1.5,
            volumeRatio: 1.2,
            momentum5: 0.3,
            momentum10: 0.5,
            isGreen: 1
        };

        console.log('\nTesting prediction...');
        const prediction = await predict(sampleFeatures);
        console.log('Prediction:', prediction);

        console.log('\nTesting signal analysis...');
        const analysis = await analyzeSignal(sampleFeatures, 'BUY');
        console.log('Analysis:', analysis);

        console.log('\n=== Test Complete ===');
    }

    test().catch(console.error);
}
