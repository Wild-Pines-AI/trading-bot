/**
 * Historical Data Collector
 * Fetches and stores historical price data from Alpaca API
 */

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });
const fs = require('fs');
const path = require('path');

const ALPACA_DATA = 'https://data.alpaca.markets';
const DATA_DIR = path.join(__dirname, '..', 'data', 'historical');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}

/**
 * Fetch historical bars from Alpaca
 */
async function fetchBars(symbol, timeframe, startDate, endDate, limit = 10000) {
    const params = new URLSearchParams({
        start: startDate,
        end: endDate,
        timeframe: timeframe,
        limit: limit.toString(),
        feed: 'iex'
    });

    const url = `${ALPACA_DATA}/v2/stocks/${symbol}/bars?${params}`;

    console.log(`Fetching ${symbol} ${timeframe} bars from ${startDate} to ${endDate}...`);

    const response = await fetch(url, {
        headers: {
            'APCA-API-KEY-ID': process.env.ALPACA_API_KEY,
            'APCA-API-SECRET-KEY': process.env.ALPACA_SECRET_KEY
        }
    });

    if (!response.ok) {
        throw new Error(`API error: ${response.status} ${await response.text()}`);
    }

    const data = await response.json();
    return data.bars || [];
}

/**
 * Fetch all historical data with pagination
 */
async function fetchAllBars(symbol, timeframe, startDate, endDate) {
    let allBars = [];
    let currentStart = startDate;
    let hasMore = true;

    while (hasMore) {
        const bars = await fetchBars(symbol, timeframe, currentStart, endDate);

        if (bars.length === 0) {
            hasMore = false;
        } else {
            allBars = allBars.concat(bars);
            // Get the timestamp of the last bar and move forward
            const lastBar = bars[bars.length - 1];
            const lastTime = new Date(lastBar.t);
            lastTime.setMinutes(lastTime.getMinutes() + 1);
            currentStart = lastTime.toISOString();

            console.log(`  Fetched ${bars.length} bars, total: ${allBars.length}`);

            // If we got less than limit, we're done
            if (bars.length < 10000) {
                hasMore = false;
            }

            // Rate limiting - Alpaca free tier is 200 req/min
            await sleep(350);
        }
    }

    return allBars;
}

/**
 * Save bars to JSON file
 */
function saveBars(symbol, timeframe, bars) {
    const filename = `${symbol}_${timeframe}.json`;
    const filepath = path.join(DATA_DIR, filename);

    const data = {
        symbol: symbol,
        timeframe: timeframe,
        count: bars.length,
        startDate: bars.length > 0 ? bars[0].t : null,
        endDate: bars.length > 0 ? bars[bars.length - 1].t : null,
        fetchedAt: new Date().toISOString(),
        bars: bars.map(b => ({
            t: b.t,           // timestamp
            o: b.o,           // open
            h: b.h,           // high
            l: b.l,           // low
            c: b.c,           // close
            v: b.v,           // volume
            vw: b.vw          // volume weighted average price
        }))
    };

    fs.writeFileSync(filepath, JSON.stringify(data, null, 2));
    console.log(`Saved ${bars.length} bars to ${filename}`);
    return filepath;
}

/**
 * Load bars from JSON file
 */
function loadBars(symbol, timeframe) {
    const filename = `${symbol}_${timeframe}.json`;
    const filepath = path.join(DATA_DIR, filename);

    if (!fs.existsSync(filepath)) {
        return null;
    }

    const data = JSON.parse(fs.readFileSync(filepath, 'utf8'));
    return data;
}

/**
 * Convert bars to CSV format
 */
function barsToCSV(bars) {
    const header = 'timestamp,open,high,low,close,volume,vwap\n';
    const rows = bars.map(b =>
        `${b.t},${b.o},${b.h},${b.l},${b.c},${b.v},${b.vw || ''}`
    ).join('\n');
    return header + rows;
}

/**
 * Save bars as CSV
 */
function saveBarsCSV(symbol, timeframe, bars) {
    const filename = `${symbol}_${timeframe}.csv`;
    const filepath = path.join(DATA_DIR, filename);
    fs.writeFileSync(filepath, barsToCSV(bars));
    console.log(`Saved CSV to ${filename}`);
    return filepath;
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Get date string for N days/years ago
 */
function getDateAgo(days) {
    const date = new Date();
    date.setDate(date.getDate() - days);
    return date.toISOString().split('T')[0];
}

/**
 * Main collection function
 */
async function collectData(options = {}) {
    const {
        symbols = ['SPY', 'QQQ'],
        dailyYears = 5,
        intradayDays = 30,
        includeIntraday = true
    } = options;

    const results = {
        daily: {},
        intraday: {}
    };

    console.log('\n========================================');
    console.log('Starting Historical Data Collection');
    console.log('========================================\n');

    // Calculate date ranges
    const today = new Date().toISOString().split('T')[0];
    const dailyStart = getDateAgo(dailyYears * 365);
    const intradayStart = getDateAgo(intradayDays);

    for (const symbol of symbols) {
        // Fetch daily data (5 years)
        console.log(`\n--- ${symbol} Daily Data (${dailyYears} years) ---`);
        try {
            const dailyBars = await fetchAllBars(symbol, '1Day', dailyStart, today);
            saveBars(symbol, '1Day', dailyBars);
            saveBarsCSV(symbol, '1Day', dailyBars);
            results.daily[symbol] = {
                count: dailyBars.length,
                start: dailyBars[0]?.t,
                end: dailyBars[dailyBars.length - 1]?.t
            };
        } catch (error) {
            console.error(`Error fetching ${symbol} daily:`, error.message);
            results.daily[symbol] = { error: error.message };
        }

        // Fetch intraday data (1-minute, 30 days)
        if (includeIntraday) {
            console.log(`\n--- ${symbol} Intraday Data (${intradayDays} days) ---`);
            try {
                const intradayBars = await fetchAllBars(symbol, '1Min', intradayStart, today);
                saveBars(symbol, '1Min', intradayBars);
                saveBarsCSV(symbol, '1Min', intradayBars);
                results.intraday[symbol] = {
                    count: intradayBars.length,
                    start: intradayBars[0]?.t,
                    end: intradayBars[intradayBars.length - 1]?.t
                };
            } catch (error) {
                console.error(`Error fetching ${symbol} intraday:`, error.message);
                results.intraday[symbol] = { error: error.message };
            }
        }
    }

    console.log('\n========================================');
    console.log('Data Collection Complete');
    console.log('========================================');
    console.log('\nResults:', JSON.stringify(results, null, 2));

    return results;
}

// Export functions
module.exports = {
    fetchBars,
    fetchAllBars,
    saveBars,
    loadBars,
    saveBarsCSV,
    collectData,
    DATA_DIR
};

// Run if called directly
if (require.main === module) {
    collectData({
        symbols: ['SPY', 'QQQ'],
        dailyYears: 5,
        intradayDays: 30,
        includeIntraday: true
    }).catch(console.error);
}
