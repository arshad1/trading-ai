import dotenv from "dotenv";
dotenv.config();

import { getStrategy, strategies } from "./strategies";

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
const API_URL = "https://api.deepseek.com/chat/completions";

export interface AIAnalysis {
    bias: "BULLISH" | "BEARISH" | "NEUTRAL";
    entry?: number;
    sl?: number;
    tp?: number;
    reason: string;
}

export async function analyzeMarket(
    symbol: string,
    data15m: any[],
    data5m: any[],
    data1m: any[],
    executionMode: string = "MARKET",
    aiModel: string = "deepseek-chat",
    strategyId: string = "quick_scalp"
): Promise<AIAnalysis> {
    if (!DEEPSEEK_API_KEY) {
        return { bias: "NEUTRAL", reason: "Missing DEEPSEEK_API_KEY" };
    }

    try {
        // Look up strategy by ID, fallback to first strategy
        const strategy = getStrategy(strategyId) || strategies[0];
        const prompt = strategy.buildPrompt(symbol, data15m, data5m, data1m, executionMode);

        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: aiModel,
                messages: [
                    { role: "system", content: "You are a helpful assistant that analyzes financial markets." },
                    { role: "user", content: prompt }
                ],
                temperature: 0.1
            })
        });

        if (!response.ok) {
            const errText = await response.text();
            throw new Error(`DeepSeek API Error: ${response.status} - ${errText}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;

        if (!content) {
            return { bias: "NEUTRAL", reason: "No response content from AI" };
        }

        // Clean markdown code blocks if present
        const cleanJson = content.replace(/```json/g, "").replace(/```/g, "").trim();
        return JSON.parse(cleanJson);

    } catch (error) {
        console.error("AI Analysis Failed:", error);
        return { bias: "NEUTRAL", reason: "Error in analysis" };
    }
}

export async function selectBestStrategy(
    symbol: string,
    data15m: any[],
    data5m: any[],
    aiModel: string = "deepseek-chat",
    availableStrategies: { id: string; name: string; description: string }[]
): Promise<{ strategyId: string; reason: string }> {
    if (!DEEPSEEK_API_KEY) {
        return { strategyId: "quick_scalp", reason: "Missing API key, defaulting" };
    }

    try {
        const strategiesList = availableStrategies.map(s => `- ${s.id}: ${s.name} — ${s.description}`).join("\n");

        const prompt = `
You are a market condition classifier. Analyze the current market data and select the BEST trading strategy.

Symbol: ${symbol}

Available Strategies:
${strategiesList}

Market Data (Last 8 candles):
15M: ${JSON.stringify(data15m.slice(-8).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, ema200: c.ema_200, rsi: c.rsi })))}
5M: ${JSON.stringify(data5m.slice(-8).map(c => ({ t: c.time, o: c.open, h: c.high, l: c.low, c: c.close, ema50: c.ema_50, rsi: c.rsi, atr: c.atr })))}

Classification Rules:
- If EMAs are aligned (50 > 200 or 50 < 200) with clear slope → TRENDING → use "trend_following"
- If price is bouncing between clear high/low with flat EMAs → RANGING → use "range_trading"
- If RSI is at extremes (>75 or <25) and price far from EMA → OVEREXTENDED → use "mean_reversion"
- If ATR is expanding with volume surge and price breaking levels → BREAKOUT → use "breakout_momentum"
- If market has clear institutional patterns (sweeps, displacement) → SMART MONEY → use "smc_ict"
- If EMA 50 is flat but ATR is normal → CHANNEL → use "gaussian_channel"
- If market is choppy/uncertain with no clear condition → SCALP → use "quick_scalp"

Output strictly in JSON format with no markdown:
{
  "strategyId": "one of the strategy IDs listed above",
  "reason": "Brief explanation of market condition detected"
}`;

        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: aiModel,
                messages: [
                    { role: "system", content: "You are a market condition classifier. Output only valid JSON." },
                    { role: "user", content: prompt }
                ],
                temperature: 0.1
            })
        });

        if (!response.ok) {
            throw new Error(`API Error: ${response.status}`);
        }

        const data = await response.json();
        const content = data.choices?.[0]?.message?.content;
        if (!content) {
            return { strategyId: "quick_scalp", reason: "No AI response" };
        }

        const cleanJson = content.replace(/```json/g, "").replace(/```/g, "").trim();
        const result = JSON.parse(cleanJson);

        // Validate the returned strategy ID exists
        const validIds = availableStrategies.map(s => s.id);
        if (!validIds.includes(result.strategyId)) {
            return { strategyId: "quick_scalp", reason: "AI returned invalid strategy, defaulting" };
        }

        return result;

    } catch (error) {
        console.error("Strategy Selection Failed:", error);
        return { strategyId: "quick_scalp", reason: "Error in strategy selection" };
    }
}
