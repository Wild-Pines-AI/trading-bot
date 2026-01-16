/**
 * Advanced Strategies Module
 * Multi-timeframe analysis, confluence scoring, and ensemble strategies
 */

class AdvancedStrategies {
    constructor(alpaca, config = {}) {
        this.alpaca = alpaca;

        // Timeframes for analysis
        this.timeframes = config.timeframes || ['1Min', '5Min', '15Min', '1Hour'];

        // Confluence thresholds
        this.strongConfluenceThreshold = config.strongConfluenceThreshold || 0.7;
        this.weakConfluenceThreshold = config.weakConfluenceThreshold || 0.3;

        // Strategy weights
        this.strategyWeights = config.strategyWeights || {
            momentum: 0.3,
            meanReversion: 0.2,
            breakout: 0.25,
            volumeProfile: 0.25
        };

        // Cache for bars data
        this.barsCache = new Map();
        this.cacheDurationMs = 30000; // 30 seconds

        console.log('Advanced Strategies module initialized');
    }

    /**
     * Get cached bars or fetch new ones
     */
    async getBars(symbol, timeframe, limit = 50) {
        const cacheKey = `${symbol}_${timeframe}`;
        const cached = this.barsCache.get(cacheKey);

        if (cached && Date.now() - cached.timestamp < this.cacheDurationMs) {
            return cached.bars;
        }

        try {
            const bars = await this.alpaca.getBarsV2(symbol, { timeframe, limit });
            const barArray = [];
            for await (const bar of bars) {
                barArray.push({
                    t: bar.Timestamp,
                    o: bar.OpenPrice,
                    h: bar.HighPrice,
                    l: bar.LowPrice,
                    c: bar.ClosePrice,
                    v: bar.Volume
                });
            }

            this.barsCache.set(cacheKey, {
                bars: barArray,
                timestamp: Date.now()
            });

            return barArray;
        } catch (error) {
            console.error(`Error fetching ${timeframe} bars for ${symbol}:`, error.message);
            return [];
        }
    }

    /**
     * Calculate technical indicators for a timeframe
     */
    calculateIndicators(bars) {
        if (bars.length < 20) return null;

        const closes = bars.map(b => b.c);
        const highs = bars.map(b => b.h);
        const lows = bars.map(b => b.l);
        const volumes = bars.map(b => b.v);

        // Current price
        const currentPrice = closes[closes.length - 1];

        // SMA calculations
        const sma5 = this.sma(closes, 5);
        const sma10 = this.sma(closes, 10);
        const sma20 = this.sma(closes, 20);

        // EMA calculations
        const ema9 = this.ema(closes, 9);
        const ema21 = this.ema(closes, 21);

        // RSI
        const rsi = this.calculateRSI(closes, 14);

        // MACD
        const macd = this.calculateMACD(closes);

        // Bollinger Bands
        const bb = this.calculateBollingerBands(closes, 20);

        // ATR
        const atr = this.calculateATR(highs, lows, closes, 14);

        // Volume analysis
        const avgVolume = this.sma(volumes, 20);
        const volumeRatio = volumes[volumes.length - 1] / avgVolume;

        // Momentum
        const momentum5 = ((currentPrice - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;
        const momentum10 = bars.length >= 11 ?
            ((currentPrice - closes[closes.length - 11]) / closes[closes.length - 11]) * 100 : 0;

        // Trend strength
        const trendStrength = this.calculateTrendStrength(closes);

        // Support/Resistance
        const { support, resistance } = this.calculateSupportResistance(highs, lows, closes);

        return {
            currentPrice,
            sma5, sma10, sma20,
            ema9, ema21,
            rsi,
            macd: macd.macd,
            macdSignal: macd.signal,
            macdHistogram: macd.histogram,
            bbUpper: bb.upper,
            bbMiddle: bb.middle,
            bbLower: bb.lower,
            bbPosition: (currentPrice - bb.lower) / (bb.upper - bb.lower),
            atr,
            atrPercent: (atr / currentPrice) * 100,
            volumeRatio,
            momentum5,
            momentum10,
            trendStrength,
            support,
            resistance
        };
    }

    /**
     * Analyze single timeframe
     */
    analyzeTimeframe(indicators) {
        if (!indicators) return { signal: 'NEUTRAL', score: 0, reasons: [] };

        let bullishScore = 0;
        let bearishScore = 0;
        const reasons = [];

        // Trend analysis (SMA/EMA)
        if (indicators.currentPrice > indicators.sma20) {
            bullishScore += 0.15;
            reasons.push('Price > SMA20');
        } else {
            bearishScore += 0.15;
            reasons.push('Price < SMA20');
        }

        if (indicators.ema9 > indicators.ema21) {
            bullishScore += 0.1;
            reasons.push('EMA9 > EMA21');
        } else {
            bearishScore += 0.1;
            reasons.push('EMA9 < EMA21');
        }

        // RSI analysis
        if (indicators.rsi > 70) {
            bearishScore += 0.15;
            reasons.push('RSI overbought');
        } else if (indicators.rsi < 30) {
            bullishScore += 0.15;
            reasons.push('RSI oversold');
        } else if (indicators.rsi > 50) {
            bullishScore += 0.05;
        } else {
            bearishScore += 0.05;
        }

        // MACD analysis
        if (indicators.macdHistogram > 0) {
            bullishScore += 0.15;
            if (indicators.macdHistogram > indicators.macd * 0.1) {
                reasons.push('Strong MACD momentum');
            }
        } else {
            bearishScore += 0.15;
            if (indicators.macdHistogram < indicators.macd * -0.1) {
                reasons.push('Strong bearish MACD');
            }
        }

        // Bollinger Bands position
        if (indicators.bbPosition > 0.8) {
            bearishScore += 0.1;
            reasons.push('Near BB upper');
        } else if (indicators.bbPosition < 0.2) {
            bullishScore += 0.1;
            reasons.push('Near BB lower');
        }

        // Momentum
        if (indicators.momentum5 > 0.1) {
            bullishScore += 0.15;
            reasons.push(`Momentum +${indicators.momentum5.toFixed(2)}%`);
        } else if (indicators.momentum5 < -0.1) {
            bearishScore += 0.15;
            reasons.push(`Momentum ${indicators.momentum5.toFixed(2)}%`);
        }

        // Volume confirmation
        if (indicators.volumeRatio > 1.5) {
            const boost = 0.1;
            if (bullishScore > bearishScore) {
                bullishScore += boost;
                reasons.push('Volume confirms bullish');
            } else {
                bearishScore += boost;
                reasons.push('Volume confirms bearish');
            }
        }

        // Support/Resistance proximity
        const distToSupport = (indicators.currentPrice - indicators.support) / indicators.currentPrice;
        const distToResistance = (indicators.resistance - indicators.currentPrice) / indicators.currentPrice;

        if (distToSupport < 0.005) {
            bullishScore += 0.1;
            reasons.push('At support level');
        }
        if (distToResistance < 0.005) {
            bearishScore += 0.1;
            reasons.push('At resistance level');
        }

        // Calculate net score
        const netScore = bullishScore - bearishScore;
        let signal = 'NEUTRAL';

        if (netScore > 0.2) signal = 'BULLISH';
        else if (netScore < -0.2) signal = 'BEARISH';

        return {
            signal,
            score: netScore,
            bullishScore,
            bearishScore,
            reasons
        };
    }

    /**
     * Multi-timeframe analysis with confluence scoring
     */
    async analyzeMultiTimeframe(symbol) {
        const analyses = {};
        const allReasons = [];

        // Analyze each timeframe
        for (const tf of this.timeframes) {
            const bars = await this.getBars(symbol, tf);
            const indicators = this.calculateIndicators(bars);
            const analysis = this.analyzeTimeframe(indicators);

            analyses[tf] = {
                ...analysis,
                indicators
            };

            if (analysis.reasons.length > 0) {
                allReasons.push(`[${tf}] ${analysis.reasons.slice(0, 2).join(', ')}`);
            }
        }

        // Calculate confluence score
        const timeframeWeights = {
            '1Min': 0.15,
            '5Min': 0.25,
            '15Min': 0.30,
            '1Hour': 0.30
        };

        let weightedScore = 0;
        let bullishCount = 0;
        let bearishCount = 0;

        for (const [tf, analysis] of Object.entries(analyses)) {
            const weight = timeframeWeights[tf] || 0.25;
            weightedScore += analysis.score * weight;

            if (analysis.signal === 'BULLISH') bullishCount++;
            else if (analysis.signal === 'BEARISH') bearishCount++;
        }

        // Confluence determination
        const totalTimeframes = this.timeframes.length;
        const bullishConfluence = bullishCount / totalTimeframes;
        const bearishConfluence = bearishCount / totalTimeframes;

        let confluenceSignal = 'NEUTRAL';
        let confluenceStrength = 'WEAK';

        if (bullishConfluence >= this.strongConfluenceThreshold) {
            confluenceSignal = 'STRONG_BULLISH';
            confluenceStrength = 'STRONG';
        } else if (bullishConfluence >= this.weakConfluenceThreshold && weightedScore > 0.1) {
            confluenceSignal = 'BULLISH';
            confluenceStrength = 'MODERATE';
        } else if (bearishConfluence >= this.strongConfluenceThreshold) {
            confluenceSignal = 'STRONG_BEARISH';
            confluenceStrength = 'STRONG';
        } else if (bearishConfluence >= this.weakConfluenceThreshold && weightedScore < -0.1) {
            confluenceSignal = 'BEARISH';
            confluenceStrength = 'MODERATE';
        }

        return {
            symbol,
            timestamp: new Date().toISOString(),
            timeframeAnalyses: analyses,
            confluence: {
                signal: confluenceSignal,
                strength: confluenceStrength,
                weightedScore,
                bullishTimeframes: bullishCount,
                bearishTimeframes: bearishCount,
                neutralTimeframes: totalTimeframes - bullishCount - bearishCount
            },
            recommendation: this.getRecommendation(confluenceSignal, weightedScore),
            reasons: allReasons.slice(0, 5)
        };
    }

    /**
     * Get trading recommendation based on confluence
     */
    getRecommendation(signal, score) {
        if (signal === 'STRONG_BULLISH' && score > 0.3) {
            return { action: 'BUY_CALL', confidence: 'HIGH' };
        } else if (signal === 'BULLISH' && score > 0.15) {
            return { action: 'BUY_CALL', confidence: 'MEDIUM' };
        } else if (signal === 'STRONG_BEARISH' && score < -0.3) {
            return { action: 'BUY_PUT', confidence: 'HIGH' };
        } else if (signal === 'BEARISH' && score < -0.15) {
            return { action: 'BUY_PUT', confidence: 'MEDIUM' };
        }
        return { action: 'HOLD', confidence: 'LOW' };
    }

    /**
     * Ensemble strategy analysis
     */
    async runEnsembleStrategies(symbol) {
        const bars1min = await this.getBars(symbol, '1Min', 100);
        const bars5min = await this.getBars(symbol, '5Min', 50);

        if (bars1min.length < 50) {
            return { signal: 'HOLD', confidence: 0, reason: 'Insufficient data' };
        }

        const strategies = {
            momentum: this.momentumStrategy(bars1min),
            meanReversion: this.meanReversionStrategy(bars1min),
            breakout: this.breakoutStrategy(bars5min.length >= 20 ? bars5min : bars1min),
            volumeProfile: this.volumeProfileStrategy(bars1min)
        };

        // Weighted voting
        let weightedSignal = 0;
        const votes = { BUY: 0, SELL: 0, HOLD: 0 };
        const reasons = [];

        for (const [name, result] of Object.entries(strategies)) {
            const weight = this.strategyWeights[name] || 0.25;

            if (result.signal === 'BUY') {
                weightedSignal += weight * result.confidence;
                votes.BUY += weight;
                reasons.push(`${name}: BUY (${(result.confidence * 100).toFixed(0)}%)`);
            } else if (result.signal === 'SELL') {
                weightedSignal -= weight * result.confidence;
                votes.SELL += weight;
                reasons.push(`${name}: SELL (${(result.confidence * 100).toFixed(0)}%)`);
            } else {
                votes.HOLD += weight;
            }
        }

        // Determine final signal
        let finalSignal = 'HOLD';
        let confidence = Math.abs(weightedSignal);

        if (weightedSignal > 0.3 && votes.BUY > votes.SELL) {
            finalSignal = 'BUY';
        } else if (weightedSignal < -0.3 && votes.SELL > votes.BUY) {
            finalSignal = 'SELL';
        }

        return {
            signal: finalSignal,
            confidence,
            weightedSignal,
            votes,
            strategies,
            reasons
        };
    }

    /**
     * Momentum Strategy
     */
    momentumStrategy(bars) {
        const closes = bars.map(b => b.c);
        const momentum5 = ((closes[closes.length - 1] - closes[closes.length - 6]) / closes[closes.length - 6]) * 100;
        const momentum10 = ((closes[closes.length - 1] - closes[closes.length - 11]) / closes[closes.length - 11]) * 100;

        // Check for momentum alignment
        const aligned = (momentum5 > 0 && momentum10 > 0) || (momentum5 < 0 && momentum10 < 0);

        if (momentum5 > 0.05 && aligned) {
            return { signal: 'BUY', confidence: Math.min(1, Math.abs(momentum5) / 0.2) };
        } else if (momentum5 < -0.05 && aligned) {
            return { signal: 'SELL', confidence: Math.min(1, Math.abs(momentum5) / 0.2) };
        }

        return { signal: 'HOLD', confidence: 0.5 };
    }

    /**
     * Mean Reversion Strategy
     */
    meanReversionStrategy(bars) {
        const closes = bars.map(b => b.c);
        const sma20 = this.sma(closes, 20);
        const std = this.standardDeviation(closes.slice(-20));
        const currentPrice = closes[closes.length - 1];

        const zScore = (currentPrice - sma20) / std;

        if (zScore < -2) {
            return { signal: 'BUY', confidence: Math.min(1, Math.abs(zScore) / 3) };
        } else if (zScore > 2) {
            return { signal: 'SELL', confidence: Math.min(1, Math.abs(zScore) / 3) };
        }

        return { signal: 'HOLD', confidence: 0.5 };
    }

    /**
     * Breakout Strategy
     */
    breakoutStrategy(bars) {
        const highs = bars.map(b => b.h);
        const lows = bars.map(b => b.l);
        const closes = bars.map(b => b.c);
        const volumes = bars.map(b => b.v);

        const recentHigh = Math.max(...highs.slice(-20));
        const recentLow = Math.min(...lows.slice(-20));
        const currentPrice = closes[closes.length - 1];
        const avgVolume = this.sma(volumes, 20);
        const currentVolume = volumes[volumes.length - 1];

        const volumeConfirmation = currentVolume > avgVolume * 1.5;

        // Breakout above recent high
        if (currentPrice > recentHigh * 0.998 && volumeConfirmation) {
            return { signal: 'BUY', confidence: 0.8 };
        }
        // Breakdown below recent low
        if (currentPrice < recentLow * 1.002 && volumeConfirmation) {
            return { signal: 'SELL', confidence: 0.8 };
        }

        return { signal: 'HOLD', confidence: 0.5 };
    }

    /**
     * Volume Profile Strategy
     */
    volumeProfileStrategy(bars) {
        const volumes = bars.map(b => b.v);
        const closes = bars.map(b => b.c);

        const avgVolume = this.sma(volumes, 20);
        const currentVolume = volumes[volumes.length - 1];
        const volumeRatio = currentVolume / avgVolume;

        const priceChange = (closes[closes.length - 1] - closes[closes.length - 2]) / closes[closes.length - 2];

        // High volume with price increase = bullish
        if (volumeRatio > 2 && priceChange > 0.001) {
            return { signal: 'BUY', confidence: Math.min(1, volumeRatio / 3) };
        }
        // High volume with price decrease = bearish
        if (volumeRatio > 2 && priceChange < -0.001) {
            return { signal: 'SELL', confidence: Math.min(1, volumeRatio / 3) };
        }

        return { signal: 'HOLD', confidence: 0.5 };
    }

    // === HELPER FUNCTIONS ===

    sma(data, period) {
        if (data.length < period) return data[data.length - 1];
        return data.slice(-period).reduce((a, b) => a + b, 0) / period;
    }

    ema(data, period) {
        const multiplier = 2 / (period + 1);
        let ema = this.sma(data.slice(0, period), period);
        for (let i = period; i < data.length; i++) {
            ema = (data[i] - ema) * multiplier + ema;
        }
        return ema;
    }

    standardDeviation(data) {
        const mean = data.reduce((a, b) => a + b, 0) / data.length;
        const squaredDiffs = data.map(x => Math.pow(x - mean, 2));
        return Math.sqrt(squaredDiffs.reduce((a, b) => a + b, 0) / data.length);
    }

    calculateRSI(closes, period = 14) {
        if (closes.length < period + 1) return 50;

        let gains = 0, losses = 0;
        for (let i = closes.length - period; i < closes.length; i++) {
            const change = closes[i] - closes[i - 1];
            if (change > 0) gains += change;
            else losses -= change;
        }

        const avgGain = gains / period;
        const avgLoss = losses / period;
        const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
        return 100 - (100 / (1 + rs));
    }

    calculateMACD(closes) {
        const ema12 = this.ema(closes, 12);
        const ema26 = this.ema(closes, 26);
        const macd = ema12 - ema26;

        // Signal line (simplified)
        const signal = macd * 0.9; // Approximation
        const histogram = macd - signal;

        return { macd, signal, histogram };
    }

    calculateBollingerBands(closes, period = 20) {
        const middle = this.sma(closes, period);
        const std = this.standardDeviation(closes.slice(-period));
        return {
            upper: middle + 2 * std,
            middle,
            lower: middle - 2 * std
        };
    }

    calculateATR(highs, lows, closes, period = 14) {
        if (highs.length < period + 1) return 0;

        let trSum = 0;
        for (let i = highs.length - period; i < highs.length; i++) {
            const tr = Math.max(
                highs[i] - lows[i],
                Math.abs(highs[i] - closes[i - 1]),
                Math.abs(lows[i] - closes[i - 1])
            );
            trSum += tr;
        }
        return trSum / period;
    }

    calculateTrendStrength(closes) {
        if (closes.length < 20) return 0;

        const sma20 = this.sma(closes, 20);
        const aboveSma = closes.slice(-20).filter(c => c > sma20).length;
        return (aboveSma / 20) * 2 - 1; // -1 to 1 scale
    }

    calculateSupportResistance(highs, lows, closes) {
        const recentHighs = highs.slice(-20);
        const recentLows = lows.slice(-20);

        // Simple pivot points
        const resistance = Math.max(...recentHighs);
        const support = Math.min(...recentLows);

        return { support, resistance };
    }

    /**
     * Get analysis summary for dashboard
     */
    async getAnalysisSummary(symbols = ['SPY', 'QQQ']) {
        const summaries = {};

        for (const symbol of symbols) {
            const mtf = await this.analyzeMultiTimeframe(symbol);
            const ensemble = await this.runEnsembleStrategies(symbol);

            summaries[symbol] = {
                multiTimeframe: {
                    signal: mtf.confluence.signal,
                    strength: mtf.confluence.strength,
                    score: mtf.confluence.weightedScore
                },
                ensemble: {
                    signal: ensemble.signal,
                    confidence: ensemble.confidence,
                    votes: ensemble.votes
                },
                recommendation: mtf.recommendation,
                reasons: [
                    ...(mtf.reasons || []).slice(0, 3),
                    ...(ensemble.reasons || []).slice(0, 2)
                ]
            };
        }

        return {
            timestamp: new Date().toISOString(),
            analyses: summaries
        };
    }

    /**
     * Clear cache
     */
    clearCache() {
        this.barsCache.clear();
    }
}

module.exports = { AdvancedStrategies };
