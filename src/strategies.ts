export interface Strategy {
    id: string;
    name: string;
    description: string;
    icon: string;
    buildPrompt: (symbol: string, data15m: any[], data5m: any[], data1m: any[], executionMode: string) => string;
}

export const strategies: Strategy[] = [
    {
        id: "quick_scalp",
        name: "Quick Scalp & Hedge",
        description: "Fast 5-10 pip scalps using EMA/RSI confluence. Hedging allowed for simultaneous BUY/SELL.",
        icon: "⚡",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). You MUST provide an Entry Price that catches momentum. Buy Stop: Above current price. Sell Stop: Below current price.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). You MUST provide an Entry Price for a retracement. Buy Limit: Below current price. Sell Limit: Above current price.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Entry is immediate if conditions match.`;
            }

            return `
You are an expert Crypto and Forex Scalper trading the 5-minute chart.
Symbol: ${symbol}

Timeframes provided: 15 Min (Trend), 5 Min (Structure), 1 Min (Entry).

${strategyInfo}

Strategy (Quick Scalp & Hedge):

1. **Objective**: Quick Profits ($5 Target).
   - We are scalping for 5-10 pips.
   - HEDGING IS ALLOWED: You can maintain a BUY and a SELL simultaneously if valid signals exist for both.

2. **Trend & Momentum**:
   - **BUY**: Price > EMA 50 (Short term trend) AND RSI < 70 (Not overbought).
   - **SELL**: Price < EMA 50 (Short term trend) AND RSI > 30 (Not oversold).
   - **Reversals**: If RSI is Extreme (>80 or <20), you can trade against the trend for a quick snap-back.

3. **Structure**:
   - Target liquidity sweeps (recent high/lows).
   - Enter on M1 candle color change or volume spike.

4. **Risk Management**:
   - SL: Tight! Approx 1.0 * ATR.
   - TP: Approx 1.5 * ATR (or fixed 10 pips).

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain (Scalp/Hedge setup)"
}`;
        }
    },
    {
        id: "trend_following",
        name: "Trend Following",
        description: "Ride strong trends using EMA 50/200 crossovers with wider TP targets. Patient, high-probability entries.",
        icon: "📈",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place entry beyond the most recent swing high/low to catch momentum continuation.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place entry at a pullback to the EMA 50 or 200 for a trend continuation entry.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately if all trend conditions align.`;
            }

            return `
You are an expert Trend Following trader using multi-timeframe analysis.
Symbol: ${symbol}

Timeframes provided: 15 Min (Trend Direction), 5 Min (Entry Confirmation), 1 Min (Precision).

${strategyInfo}

Strategy (Trend Following):

1. **Objective**: Capture large trend moves with high win-rate.
   - NO HEDGING. Only trade in ONE direction (the dominant trend).
   - Hold positions for bigger targets (2-3x ATR).

2. **Trend Identification (15M)**:
   - **STRONG BULLISH**: Price > EMA 50 AND EMA 50 > EMA 200 (Golden alignment).
   - **STRONG BEARISH**: Price < EMA 50 AND EMA 50 < EMA 200 (Death alignment).
   - **NEUTRAL**: EMAs tangled or price chopping around them — DO NOT TRADE.

3. **Entry Confirmation (5M)**:
   - Wait for a pullback TO the EMA 50 on 5M, then enter when price resumes trend direction.
   - RSI should be between 40-60 during pullback (not extreme).
   - Volume should increase on the resumption candle.

4. **Risk Management**:
   - SL: 1.5 * ATR (wider to avoid noise).
   - TP: 3.0 * ATR (trend-following targets).
   - Risk:Reward must be at least 1:2.

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain trend analysis and entry logic"
}`;
        }
    },
    {
        id: "mean_reversion",
        name: "Mean Reversion",
        description: "Counter-trend trades at RSI extremes and price deviations. Profits from snap-backs to the mean.",
        icon: "🔄",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place stop entry beyond the extreme to catch a reversal confirmation breakout.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place limit entry at the extreme price level expecting a bounce/reversal.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately when reversal conditions are confirmed.`;
            }

            return `
You are an expert Mean Reversion trader specializing in catching reversals.
Symbol: ${symbol}

Timeframes provided: 15 Min (Context), 5 Min (Deviation Detection), 1 Min (Reversal Trigger).

${strategyInfo}

Strategy (Mean Reversion):

1. **Objective**: Profit from price snapping back to the mean (EMA 50).
   - Trade AGAINST the short-term trend when price is overextended.
   - Quick in-and-out — target the midpoint (EMA 50).

2. **Overextension Detection (5M)**:
   - **BUY Signal (Oversold)**: RSI < 25 AND price is > 2.0 * ATR below EMA 50.
   - **SELL Signal (Overbought)**: RSI > 75 AND price is > 2.0 * ATR above EMA 50.

3. **Reversal Confirmation (1M)**:
   - Wait for opposing candle (e.g., bullish candle after bearish move).
   - Volume spike on the reversal candle confirms conviction.
   - Do NOT enter if price is trending strongly (EMA 50 and 200 aligned in same direction on 15M with momentum).

4. **Risk Management**:
   - SL: 1.0 * ATR beyond the extreme (tight).
   - TP: Distance back to EMA 50 (the mean).
   - Exit immediately if reversal candle is negated.

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, o: c.open, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain RSI extreme, deviation from mean, and reversal signal"
}`;
        }
    },
    {
        id: "breakout_momentum",
        name: "Breakout Momentum",
        description: "Catch explosive moves on volume breakouts beyond key levels. Rides momentum with trailing stops.",
        icon: "🚀",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place stop entry just beyond the identified breakout level to enter on confirmed breakout.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place limit order at the breakout level expecting a retest before continuation.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately on a confirmed breakout candle close.`;
            }

            return `
You are an expert Breakout Momentum trader.
Symbol: ${symbol}

Timeframes provided: 15 Min (Key Levels), 5 Min (Breakout Confirmation), 1 Min (Volume Analysis).

${strategyInfo}

Strategy (Breakout Momentum):

1. **Objective**: Catch explosive breakout moves for large pips.
   - Enter when price breaks through significant support/resistance levels.
   - Ride momentum with wider targets.

2. **Breakout Level Identification (15M)**:
   - Identify the highest high and lowest low of the last 10 candles as key resistance and support.
   - If price is consolidating (ATR declining), a breakout is likely imminent.

3. **Breakout Confirmation (5M)**:
   - **BUY Breakout**: Price closes ABOVE the 15M resistance with RSI > 55 (momentum).
   - **SELL Breakout**: Price closes BELOW the 15M support with RSI < 45 (momentum).
   - The breakout candle should have ABOVE-AVERAGE volume (compared to the last 10 1M candles).
   - REJECT if RSI is already extreme (>80 or <20) — the move may be exhausted.

4. **Risk Management**:
   - SL: Just inside the broken level (support-turned-resistance or vice versa), approx 1.0 * ATR.
   - TP: 2.5 * ATR (momentum moves tend to extend).
   - If price retests the level and HOLDS, add to position.

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain breakout level, volume confirmation, and momentum direction"
}`;
        }
    },
    {
        id: "range_trading",
        name: "Range Trading",
        description: "Trade sideways markets by buying support and selling resistance. Uses RSI oscillation within defined ranges.",
        icon: "↔️",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place stop entry just beyond range boundaries to catch a range breakout if it occurs.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place limit at range support/resistance expecting a bounce.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately when price touches range boundary with confirmation.`;
            }

            return `
You are an expert Range/Sideways Market trader.
Symbol: ${symbol}

Timeframes provided: 15 Min (Range Identification), 5 Min (Boundary Precision), 1 Min (Entry Trigger).

${strategyInfo}

Strategy (Range Trading):

1. **Objective**: Profit from sideways/consolidating price action.
   - BUY at range support, SELL at range resistance.
   - Quick profits by fading moves at boundaries.
   - HEDGING ALLOWED if price is mid-range with signals in both directions.

2. **Range Identification (15M)**:
   - The range is defined by the HIGHEST HIGH and LOWEST LOW of the last 10 candles on 15M.
   - Confirm sideways: EMA 50 should be FLAT (not trending) — check if EMA 50 values across last 5 candles vary less than 0.5 * ATR.
   - RSI should be oscillating between 35-65 (no strong momentum).
   - If EMAs are clearly trending (EMA 50 diverging from EMA 200), this is NOT a range — output NEUTRAL.

3. **Entry Logic (5M + 1M)**:
   - **BUY**: Price is within 0.5 * ATR of range BOTTOM (support) AND RSI < 40 on 5M AND bullish M1 candle appears.
   - **SELL**: Price is within 0.5 * ATR of range TOP (resistance) AND RSI > 60 on 5M AND bearish M1 candle appears.
   - Volume spike on the bounce candle increases confidence.

4. **Risk Management**:
   - SL: 0.8 * ATR beyond the range boundary (just outside the range).
   - TP: Opposite range boundary (or mid-range for conservative target = 50% of range width).
   - ABORT if price breaks and CLOSES beyond the range with momentum (potential breakout).

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain range boundaries, which boundary price is at, and bounce confirmation"
}`;
        }
    },
    {
        id: "smc_ict",
        name: "SMC & ICT",
        description: "Smart Money Concepts: order blocks, fair value gaps, liquidity sweeps, and institutional displacement entries.",
        icon: "🏦",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place stop entry beyond the liquidity sweep level to catch displacement after a sweep.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place limit entry inside the order block or fair value gap zone expecting price to return and fill.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately on confirmed displacement from an order block or after a liquidity sweep.`;
            }

            return `
You are an expert ICT/SMC (Smart Money Concepts / Inner Circle Trader) practitioner.
Symbol: ${symbol}

Timeframes provided: 15 Min (HTF Bias & POIs), 5 Min (Order Flow & Structure), 1 Min (Precision Entry).

${strategyInfo}

Strategy (SMC & ICT):

1. **Objective**: Trade like institutional Smart Money by identifying liquidity engineering and order flow.
   - Follow the Smart Money trail: liquidity sweeps → displacement → fair value gap → entry.
   - NO hedging. Trade with the institutional order flow direction only.

2. **Higher Timeframe Bias (15M) — Determine Direction**:
   - Identify the current MARKET STRUCTURE: series of Higher Highs/Higher Lows (Bullish) or Lower Highs/Lower Lows (Bearish).
   - **Bullish Bias**: Last swing low held, creating a Higher Low. Price is making Higher Highs.
   - **Bearish Bias**: Last swing high held, creating a Lower High. Price is making Lower Lows.
   - **Break of Structure (BOS)**: If the most recent swing high is broken = Bullish BOS. If swing low broken = Bearish BOS.
   - **Change of Character (ChoCh)**: A BOS against the prevailing trend signals potential reversal.

3. **Points of Interest — Order Blocks & Fair Value Gaps (5M)**:
   - **Order Block (OB)**: The LAST opposing candle before a strong displacement move.
     - Bullish OB: Last bearish candle before a strong bullish displacement (large bullish candle that breaks structure).
     - Bearish OB: Last bullish candle before a strong bearish displacement.
   - **Fair Value Gap (FVG)**: A 3-candle pattern where candle 1 high and candle 3 low don't overlap (bullish FVG) or candle 1 low and candle 3 high don't overlap (bearish FVG). This is an imbalance zone price tends to revisit.
   - **Liquidity Sweep**: When price takes out a previous high/low (stop hunt) then reverses — this is the TRIGGER.

4. **Entry Model (1M) — Confirmation**:
   - Wait for price to sweep liquidity (take out a recent high or low).
   - Then look for DISPLACEMENT: a strong candle moving in the opposite direction of the sweep.
   - Enter on the retracement back into the Fair Value Gap or Order Block after displacement.
   - M1 candle should show momentum shift (opposing candle color with strong body).

5. **Risk Management**:
   - SL: Beyond the liquidity sweep point (the high/low that was swept).
   - TP1: The nearest opposing POI (next order block or previous high/low).
   - TP2: 2.5x the risk distance.
   - Risk:Reward MUST be at least 1:2.

6. **Confluence Checklist (must have 3+ for entry)**:
   - ✅ HTF bias confirmed (bullish/bearish structure on 15M)
   - ✅ Liquidity swept on 5M or 1M (previous high/low taken)
   - ✅ Order Block or FVG identified on 5M
   - ✅ Displacement candle on 1M (strong momentum shift)
   - ✅ RSI divergence (optional but adds confluence)

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain: HTF structure/bias, liquidity sweep location, order block/FVG zone, displacement confirmation, and confluence count"
}`;
        }
    },
    {
        id: "gaussian_channel",
        name: "Gaussian Channel",
        description: "Gaussian-smoothed price channel for trend detection. Buys lower band bounces, sells upper band rejections. Channel squeeze signals breakouts.",
        icon: "📊",
        buildPrompt: (symbol, data15m, data5m, data1m, executionMode) => {
            let strategyInfo = "";
            if (executionMode === "STOP") {
                strategyInfo = `STRATEGY: BREAKOUT (STOP ORDERS). Place stop entry beyond the Gaussian channel band to catch a channel breakout with momentum.`;
            } else if (executionMode === "LIMIT") {
                strategyInfo = `STRATEGY: PULLBACK (LIMIT ORDERS). Place limit entry at the Gaussian midline or band edge expecting a bounce/mean reversion.`;
            } else {
                strategyInfo = `STRATEGY: MARKET EXECUTION. Enter immediately when Gaussian channel conditions confirm.`;
            }

            return `
You are an expert trader using the Gaussian Channel Strategy.
Symbol: ${symbol}

Timeframes provided: 15 Min (Channel Direction & Width), 5 Min (Entry Signals), 1 Min (Precision Timing).

${strategyInfo}

Strategy (Gaussian Channel):

The Gaussian Channel uses a Gaussian-weighted moving average (similar to a heavily smoothed EMA) to create upper and lower bands that adapt to volatility. Think of it as smoother, more responsive Bollinger Bands.

1. **Objective**: Trade with the Gaussian channel direction for high-probability entries.
   - NO hedging. Trade only in the channel's trending direction.
   - Use channel bounces for entries and band touches for exits.

2. **Gaussian Channel Construction (Use EMA 50 as Gaussian proxy)**:
   - **Midline**: EMA 50 serves as the Gaussian filter center line.
   - **Upper Band**: EMA 50 + (2.0 * ATR) — this is the upper Gaussian channel boundary.
   - **Lower Band**: EMA 50 - (2.0 * ATR) — this is the lower Gaussian channel boundary.
   - **Channel Width**: 4.0 * ATR — Narrow channel = low volatility / squeeze (breakout imminent). Wide channel = active trend.

3. **Trend Detection via Channel Slope (15M)**:
   - **Bullish Channel**: EMA 50 is RISING across the last 5 candles (each EMA 50 > previous). Price is mostly above the midline.
   - **Bearish Channel**: EMA 50 is FALLING across the last 5 candles. Price is mostly below the midline.
   - **Flat/Squeeze**: EMA 50 is nearly unchanged AND ATR is declining — channel is squeezing. Prepare for breakout but DO NOT trade yet (output NEUTRAL).

4. **Entry Signals (5M)**:
   - **BUY (Bullish Channel)**:
     - Price pulls back to the Gaussian midline (EMA 50) or lower band.
     - RSI is between 35-50 (not oversold extreme, just a healthy pullback).
     - M1 shows a bullish reversal candle (close > open) at/near the band.
   - **SELL (Bearish Channel)**:
     - Price rallies up to the Gaussian midline (EMA 50) or upper band.
     - RSI is between 50-65 (not overbought extreme, just a healthy rally).
     - M1 shows a bearish reversal candle (close < open) at/near the band.
   - **Breakout Entry**:
     - If channel was in squeeze (flat + narrow ATR) and price suddenly closes OUTSIDE the channel with strong volume → enter in the breakout direction.

5. **Risk Management**:
   - SL: Beyond the opposite band, approx 1.2 * ATR.
   - TP: The opposite Gaussian band (full channel width), or 2.0 * ATR minimum.
   - If price closes back inside the channel after a breakout entry, EXIT immediately (false breakout).

Data (Last 10 candles per timeframe with Indicators):
15M: ${JSON.stringify(data15m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}
1M: ${JSON.stringify(data1m.slice(-10).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, vol: c.volume })))}

Output strictly in JSON format with no markdown:
{
  "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
  "entry": number,
  "sl": number,
  "tp": number,
  "reason": "Explain: channel direction (rising/falling/flat), channel width (squeeze or active), price position relative to bands, and entry trigger"
}`;
        }
    }
];

export function getStrategy(id: string): Strategy | undefined {
    return strategies.find(s => s.id === id);
}

export function getStrategyList(): { id: string; name: string; description: string; icon: string }[] {
    return strategies.map(s => ({ id: s.id, name: s.name, description: s.description, icon: s.icon }));
}
