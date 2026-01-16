/**
 * Claude AI Market Analyst Module
 * Uses Claude API for market sentiment analysis and trading recommendations
 */

const Anthropic = require('@anthropic-ai/sdk');

class ClaudeAnalyst {
    constructor(config = {}) {
        this.apiKey = config.apiKey || process.env.ANTHROPIC_API_KEY;
        this.model = config.model || 'claude-3-haiku-20240307'; // Use Haiku for cost efficiency
        this.maxTokens = config.maxTokens || 1024;

        // Analysis cache to reduce API calls
        this.cache = new Map();
        this.cacheDurationMs = config.cacheDurationMs || 5 * 60 * 1000; // 5 minutes

        // Rate limiting
        this.lastCallTime = 0;
        this.minCallIntervalMs = config.minCallIntervalMs || 10000; // 10 seconds between calls

        // Initialize client if API key exists
        this.client = null;
        if (this.apiKey) {
            this.client = new Anthropic({ apiKey: this.apiKey });
            console.log('Claude Analyst initialized');
        } else {
            console.log('Claude Analyst: No API key found (set ANTHROPIC_API_KEY in .env)');
        }
    }

    /**
     * Check if client is ready
     */
    isReady() {
        return this.client !== null;
    }

    /**
     * Get cached result if valid
     */
    getCached(key) {
        const cached = this.cache.get(key);
        if (cached && Date.now() - cached.timestamp < this.cacheDurationMs) {
            return cached.data;
        }
        return null;
    }

    /**
     * Set cache
     */
    setCache(key, data) {
        this.cache.set(key, {
            data,
            timestamp: Date.now()
        });
    }

    /**
     * Rate limit check
     */
    canMakeCall() {
        return Date.now() - this.lastCallTime >= this.minCallIntervalMs;
    }

    /**
     * Fetch market news from free sources
     */
    async fetchMarketNews(symbols = ['SPY', 'QQQ']) {
        const news = [];

        // Try Alpaca news API (if available through main bot)
        // For now, we'll use a placeholder that can be replaced with actual news API

        try {
            // Finnhub free tier (requires API key)
            if (process.env.FINNHUB_API_KEY) {
                for (const symbol of symbols) {
                    const response = await fetch(
                        `https://finnhub.io/api/v1/company-news?symbol=${symbol}&from=${getDateStr(-1)}&to=${getDateStr(0)}&token=${process.env.FINNHUB_API_KEY}`
                    );
                    if (response.ok) {
                        const data = await response.json();
                        news.push(...data.slice(0, 5).map(n => ({
                            symbol,
                            headline: n.headline,
                            summary: n.summary,
                            source: n.source,
                            datetime: n.datetime
                        })));
                    }
                }
            }
        } catch (e) {
            console.log('News fetch error:', e.message);
        }

        return news;
    }

    /**
     * Build market context for Claude
     */
    buildMarketContext(data) {
        const { symbol, price, momentum, rsi, macd, vix, regime, positions, dailyPnL } = data;

        let context = `## Current Market Data for ${symbol}\n\n`;
        context += `- **Current Price**: $${price?.toFixed(2) || 'N/A'}\n`;
        context += `- **Short-term Momentum**: ${momentum?.toFixed(3) || 'N/A'}%\n`;
        context += `- **RSI (14)**: ${rsi?.toFixed(1) || 'N/A'}\n`;
        context += `- **MACD**: ${macd?.toFixed(4) || 'N/A'}\n`;
        context += `- **VIX (Volatility)**: ${vix?.toFixed(1) || 'N/A'}\n`;
        context += `- **Market Regime**: ${regime || 'NORMAL'}\n`;

        if (positions && positions.length > 0) {
            context += `\n## Current Positions\n`;
            for (const pos of positions) {
                context += `- ${pos.symbol}: ${pos.qty} @ $${pos.avgPrice?.toFixed(2)} (P/L: ${pos.plPercent?.toFixed(1)}%)\n`;
            }
        }

        if (dailyPnL !== undefined) {
            context += `\n## Daily Performance\n`;
            context += `- Daily P/L: $${dailyPnL.toFixed(2)}\n`;
        }

        return context;
    }

    /**
     * Analyze market conditions with Claude
     */
    async analyzeMarket(data) {
        if (!this.client) {
            return { error: 'Claude API not configured' };
        }

        // Check cache
        const cacheKey = `market_${data.symbol}_${Math.floor(Date.now() / this.cacheDurationMs)}`;
        const cached = this.getCached(cacheKey);
        if (cached) {
            return { ...cached, fromCache: true };
        }

        // Rate limit check
        if (!this.canMakeCall()) {
            return { error: 'Rate limited', retryAfterMs: this.minCallIntervalMs };
        }

        const marketContext = this.buildMarketContext(data);

        const systemPrompt = `You are an expert quantitative trading analyst specializing in 0DTE (zero days to expiration) options on SPY and QQQ. Your role is to provide concise, actionable trading analysis.

You must respond in valid JSON format with the following structure:
{
    "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
    "confidence": 0.0 to 1.0,
    "recommendation": "BUY_CALL" | "BUY_PUT" | "HOLD" | "CLOSE_POSITIONS",
    "reasoning": "Brief 1-2 sentence explanation",
    "riskFactors": ["factor1", "factor2"],
    "keyLevels": {
        "support": number,
        "resistance": number
    },
    "timeHorizon": "SCALP" | "INTRADAY"
}

Focus on:
1. Short-term momentum and price action
2. Volatility conditions (VIX levels)
3. Risk/reward for 0DTE options
4. Clear, decisive recommendations`;

        const userPrompt = `Analyze the following market data and provide your trading recommendation:

${marketContext}

${data.news && data.news.length > 0 ? `## Recent News Headlines\n${data.news.map(n => `- ${n.headline}`).join('\n')}` : ''}

Provide your analysis in the specified JSON format.`;

        try {
            this.lastCallTime = Date.now();

            const response = await this.client.messages.create({
                model: this.model,
                max_tokens: this.maxTokens,
                messages: [
                    { role: 'user', content: userPrompt }
                ],
                system: systemPrompt
            });

            const content = response.content[0].text;

            // Parse JSON response
            let analysis;
            try {
                // Extract JSON from response (handle markdown code blocks)
                const jsonMatch = content.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    analysis = JSON.parse(jsonMatch[0]);
                } else {
                    throw new Error('No JSON found in response');
                }
            } catch (parseError) {
                console.error('Failed to parse Claude response:', content);
                analysis = {
                    bias: 'NEUTRAL',
                    confidence: 0.5,
                    recommendation: 'HOLD',
                    reasoning: 'Unable to parse analysis',
                    riskFactors: ['Parse error'],
                    raw: content
                };
            }

            // Add metadata
            analysis.timestamp = new Date().toISOString();
            analysis.symbol = data.symbol;
            analysis.model = this.model;

            // Cache result
            this.setCache(cacheKey, analysis);

            return analysis;

        } catch (error) {
            console.error('Claude API error:', error.message);
            return {
                error: error.message,
                bias: 'NEUTRAL',
                confidence: 0,
                recommendation: 'HOLD'
            };
        }
    }

    /**
     * Quick sentiment check (uses less tokens)
     */
    async quickSentimentCheck(symbol, price, momentum) {
        if (!this.client) {
            return { sentiment: 'NEUTRAL', confidence: 0.5 };
        }

        const cacheKey = `sentiment_${symbol}_${Math.floor(Date.now() / 60000)}`; // 1 min cache
        const cached = this.getCached(cacheKey);
        if (cached) {
            return { ...cached, fromCache: true };
        }

        if (!this.canMakeCall()) {
            return { sentiment: 'NEUTRAL', confidence: 0.5, rateLimited: true };
        }

        try {
            this.lastCallTime = Date.now();

            const response = await this.client.messages.create({
                model: this.model,
                max_tokens: 100,
                messages: [{
                    role: 'user',
                    content: `${symbol} at $${price.toFixed(2)}, momentum ${momentum > 0 ? '+' : ''}${momentum.toFixed(3)}%. Quick sentiment (respond with just: BULLISH/BEARISH/NEUTRAL and confidence 0-100):`
                }]
            });

            const text = response.content[0].text.toUpperCase();
            let sentiment = 'NEUTRAL';
            let confidence = 0.5;

            if (text.includes('BULLISH')) sentiment = 'BULLISH';
            else if (text.includes('BEARISH')) sentiment = 'BEARISH';

            const confMatch = text.match(/(\d+)/);
            if (confMatch) {
                confidence = Math.min(100, parseInt(confMatch[1])) / 100;
            }

            const result = { sentiment, confidence, timestamp: new Date().toISOString() };
            this.setCache(cacheKey, result);
            return result;

        } catch (error) {
            return { sentiment: 'NEUTRAL', confidence: 0.5, error: error.message };
        }
    }

    /**
     * Get trade veto decision
     * Returns true if trade should be blocked
     */
    async shouldVetoTrade(tradeData) {
        if (!this.client) {
            return { veto: false, reason: 'Claude not configured' };
        }

        const { symbol, direction, price, momentum, vix, regime, mlConfidence } = tradeData;

        // Quick heuristic checks (no API call needed)
        if (regime === 'EXTREME_VOLATILITY') {
            return { veto: true, reason: 'Extreme volatility - trading paused' };
        }

        if (vix > 30 && direction === 'CALL') {
            return { veto: true, reason: 'High VIX unfavorable for calls' };
        }

        // For 0DTE, small momentum with low ML confidence is risky
        if (Math.abs(momentum) < 0.05 && mlConfidence < 0.55) {
            return { veto: true, reason: 'Weak signal - insufficient momentum and ML confidence' };
        }

        return { veto: false };
    }

    /**
     * Generate end-of-day summary
     */
    async generateDailySummary(tradingData) {
        if (!this.client) {
            return { error: 'Claude not configured' };
        }

        const { trades, dailyPnL, winRate, regime, startBalance, endBalance } = tradingData;

        const prompt = `Generate a brief trading day summary:

Trades: ${trades.length}
Daily P/L: $${dailyPnL.toFixed(2)} (${((endBalance - startBalance) / startBalance * 100).toFixed(2)}%)
Win Rate: ${(winRate * 100).toFixed(0)}%
Market Regime: ${regime}
Start Balance: $${startBalance.toFixed(2)}
End Balance: $${endBalance.toFixed(2)}

Recent trades:
${trades.slice(0, 5).map(t => `- ${t.type} ${t.symbol}: ${t.pl >= 0 ? '+' : ''}$${t.pl?.toFixed(2) || 0}`).join('\n')}

Provide a 2-3 sentence summary and one key learning point.`;

        try {
            const response = await this.client.messages.create({
                model: this.model,
                max_tokens: 256,
                messages: [{ role: 'user', content: prompt }]
            });

            return {
                summary: response.content[0].text,
                timestamp: new Date().toISOString()
            };
        } catch (error) {
            return { error: error.message };
        }
    }

    /**
     * Clear cache
     */
    clearCache() {
        this.cache.clear();
    }

    /**
     * Get status
     */
    getStatus() {
        return {
            ready: this.isReady(),
            model: this.model,
            cacheSize: this.cache.size,
            cacheDurationMs: this.cacheDurationMs,
            lastCallTime: this.lastCallTime ? new Date(this.lastCallTime).toISOString() : null,
            canMakeCall: this.canMakeCall()
        };
    }
}

// Helper function
function getDateStr(daysOffset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + daysOffset);
    return date.toISOString().split('T')[0];
}

// Singleton instance
let instance = null;

function getClaudeAnalyst(config) {
    if (!instance) {
        instance = new ClaudeAnalyst(config);
    }
    return instance;
}

module.exports = {
    ClaudeAnalyst,
    getClaudeAnalyst
};
