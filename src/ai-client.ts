import dotenv from "dotenv";
dotenv.config();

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
    executionMode: string = "MARKET"
): Promise<AIAnalysis> {
    if (!DEEPSEEK_API_KEY) {
        return { bias: "NEUTRAL", reason: "Missing DEEPSEEK_API_KEY" };
    }

    try {
        let strategyInfo = "";
        if (executionMode === "STOP") {
            strategyInfo = `
            STRATEGY: BREAKOUT (STOP ORDERS).
            - You MUST provide an Entry Price that catches momentum.
            - Buy Stop: Above current price (Break resistance).
            - Sell Stop: Below current price (Break support).
            `;
        } else if (executionMode === "LIMIT") {
            strategyInfo = `
            STRATEGY: PULLBACK (LIMIT ORDERS).
            - You MUST provide an Entry Price for a retracement.
            - Buy Limit: Below current price (Support retest).
            - Sell Limit: Above current price (Resistance retest).
            `;
        } else {
            strategyInfo = `
            STRATEGY: MARKET EXECUTION.
            - Entry is immediate if conditions match.
            `;
        }

        // Construct Prompt
        const prompt = `
      You are an expert Crypto Scalper trading the 5-minute chart.
      Symbol: ${symbol}
      
      Timeframes provided: 15 Min (Trend), 5 Min (Structure), 1 Min (Entry).
      
      ${strategyInfo}

      Strategy (5M Scalping with SMC):
      1. Trend (15M): Identify immediate trend. Do not trade against the 15M structure.
      2. Structure (5M): Look for BOS/CHoCH within the 15M leg.
      3. Key Levels (5M): Focus on recent Order Blocks and FVGs close to current price.
      4. Entry (1M): Refine entry using M1 structure shift or volume spike.
      5. Execution: 
         - Quick moves. Target recent highs/lows (Liquidity).
         - Stop Loss must be tight (just below/above the M5/M1 setup).
      6. Risk Management:
         - Reward:Risk minimum 2:1.
         - If market is ranging/slow, return NEUTRAL.
      
      Data (Last 10 candles per timeframe):
      15M: ${JSON.stringify(data15m.slice(-10))}
      5M: ${JSON.stringify(data5m.slice(-10))}
      1M: ${JSON.stringify(data1m.slice(-10))}
      
      Output strictly in JSON format with no markdown:
      {
        "bias": "BULLISH" | "BEARISH" | "NEUTRAL",
        "entry": number,
        "sl": number,
        "tp": number,
        "reason": "Scalp setup explanation"
      }
    `;

        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${DEEPSEEK_API_KEY}`
            },
            body: JSON.stringify({
                model: "deepseek-chat",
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
