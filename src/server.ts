import express from "express";
import dotenv from "dotenv";
dotenv.config();

import * as zmq from "zeromq";
import { spawn, ChildProcess } from "child_process";
import path from "path";
import { analyzeMarket, selectBestStrategy } from "./ai-client";
import { getStrategyList } from "./strategies";

const app = express();
const PORT = 3000;

// Middleware
import fs from "fs";
const publicPath = path.join(__dirname, "public");
if (fs.existsSync(publicPath)) {
    app.use(express.static(publicPath));
} else {
    // Fallback for development or if assets not copied
    app.use(express.static(path.join(__dirname, "../src/public")));
}
app.use(express.json());

// State
let pythonProcess: ChildProcess | null = null;
let sock: zmq.Request | null = null;
let isTrading = false;
let tradeInterval: NodeJS.Timeout | null = null;
const logs: string[] = [];
let lastAnalysis: any = null;
let currentSymbol = "BTCUSD#";
let currentAIModel = "deepseek-chat";
let currentStrategy = "quick_scalp";
let executionMode = "MARKET"; // MARKET, STOP, LIMIT

// Auto-Strategy Selection
let autoStrategyEnabled = false;
let autoStrategyIntervalSec = 120; // default 2 minutes
let autoStrategyTimer: NodeJS.Timeout | null = null;

function log(msg: string) {
    const timestamp = new Date().toLocaleTimeString();
    const entry = `[${timestamp}] ${msg}`;
    console.log(entry);
    logs.unshift(entry);
    if (logs.length > 50) logs.pop();
}

async function connectToBridge() {
    sock = new zmq.Request();
    sock.connect("tcp://127.0.0.1:5555");
    sock.receiveTimeout = 10000; // 10s timeout
    log("Connected to MT5 Bridge ZMQ (with timeout)");
}

class Mutex {
    private mutex = Promise.resolve();

    async dispatch<T>(fn: (() => T) | (() => PromiseLike<T>)): Promise<T> {
        const result = this.mutex.then(() => fn());
        // Append a catch-less promise to ensure the chain continues even if fn fails
        this.mutex = result.then(() => { }, () => { });
        return result;
    }
}

const zmqMutex = new Mutex();

async function sendCommand(cmd: string, payload: any = {}) {
    return zmqMutex.dispatch(async () => {
        if (!sock) throw new Error("Bridge not connected");
        await sock.send(JSON.stringify({ command: cmd, ...payload }));
        try {
            const [result] = await sock.receive();
            return JSON.parse(result.toString());
        } catch (e: any) {
            const errorMsg = `ZMQ Error (${cmd}): ${e.message}`;
            log(errorMsg);
            throw new Error(errorMsg);
        }
    });
}

async function startBridge() {
    if (pythonProcess) return;

    log("Starting Python Bridge...");
    pythonProcess = spawn("python", ["src/mt5_bridge.py"], {
        stdio: "inherit",
        cwd: process.cwd(),
    });

    // Give it a moment to start
    await new Promise((r) => setTimeout(r, 2000));
    await connectToBridge();
}

async function runAutoStrategySelection() {
    if (!autoStrategyEnabled) return;
    try {
        const symbol = currentSymbol;
        log(`[Auto-Strategy] Analyzing market conditions for ${symbol}...`);

        const [data15m, data5m] = await Promise.all([
            sendCommand("GET_DATA", { symbol, timeframe: "M15" }),
            sendCommand("GET_DATA", { symbol, timeframe: "M5" }),
        ]);

        if (data15m.status === "error" || data5m.status === "error") {
            log(`[Auto-Strategy] Data Error: ${data15m.message || data5m.message}`);
            return;
        }

        const result = await selectBestStrategy(
            symbol, data15m.data, data5m.data, currentAIModel, getStrategyList()
        );

        if (result.strategyId !== currentStrategy) {
            const oldStrategy = currentStrategy;
            currentStrategy = result.strategyId;
            log(`[Auto-Strategy] Switched: ${oldStrategy} → ${currentStrategy} | Reason: ${result.reason}`);
        } else {
            log(`[Auto-Strategy] Keeping: ${currentStrategy} | ${result.reason}`);
        }
    } catch (err: any) {
        log(`[Auto-Strategy] Error: ${err.message}`);
    }
}

function startAutoStrategy() {
    stopAutoStrategy();
    autoStrategyEnabled = true;
    runAutoStrategySelection(); // run immediately
    autoStrategyTimer = setInterval(runAutoStrategySelection, autoStrategyIntervalSec * 1000);
    log(`[Auto-Strategy] Enabled (every ${autoStrategyIntervalSec}s)`);
}

function stopAutoStrategy() {
    autoStrategyEnabled = false;
    if (autoStrategyTimer) {
        clearInterval(autoStrategyTimer);
        autoStrategyTimer = null;
    }
}

async function tradingLoop(manual: boolean = false) {
    console.log("Trading Loop");
    if (!isTrading && !manual) return;

    try {
        const symbol = currentSymbol;
        log(`Analyzing ${symbol} [${currentStrategy}]...`);

        // 0. Check Existing Positions & Profit Taker
        const positions = await sendCommand("GET_POSITIONS");
        const symbolPositions = positions.data.filter((p: any) => p.symbol === symbol);

        // Profit Taker ($5)
        for (const pos of symbolPositions) {
            if (pos.profit >= 5.0) {
                log(`Profit Taker: Closing ${pos.type} on ${symbol} at $${pos.profit}...`);
                await sendCommand("CLOSE_TRADE", {
                    ticket: pos.ticket,
                    symbol: pos.symbol,
                    type: pos.type === "BUY" ? 0 : 1,
                    volume: pos.volume
                });
                log(`Position Closed (Profit Taken).`);
            }
        }

        // 1. Get Data (Scalping Focus: M15 for Trend, M5 for Structure, M1 for Entry)
        const [data15m, data5m, data1m] = await Promise.all([
            sendCommand("GET_DATA", { symbol, timeframe: "M15" }),
            sendCommand("GET_DATA", { symbol, timeframe: "M5" }),
            sendCommand("GET_DATA", { symbol, timeframe: "M1" }),
        ]);

        if (data15m.status === "error" || data5m.status === "error") {
            log(`Data Fetch Error: ${data15m.message || data5m.message}`);
            return;
        }

        // 2. Analyze with selected strategy
        const analysis = await analyzeMarket(
            symbol,
            data15m.data,
            data5m.data,
            data1m.data,
            executionMode,
            currentAIModel,
            currentStrategy
        );
        lastAnalysis = analysis;
        log(`Analysis: ${analysis.bias} (@ ${analysis.entry}) Reason: ${analysis.reason}`);

        // 3. Trade Management (Hedging & Multiple Positions Allowed)
        const buyPositions = symbolPositions.filter((p: any) => p.type === "BUY");
        const sellPositions = symbolPositions.filter((p: any) => p.type === "SELL");
        const MAX_POSITIONS = 3;

        log(`Positions: ${buyPositions.length} BUY, ${sellPositions.length} SELL (Max: ${MAX_POSITIONS})`);

        if (analysis.bias === "BULLISH" && buyPositions.length < MAX_POSITIONS) {
            if (executionMode === "MARKET") {
                log(`Executing MARKET BUY on ${symbol} (${buyPositions.length + 1}/${MAX_POSITIONS})...`);
                const tradeResult = await sendCommand("OPEN_TRADE", {
                    action: "BUY",
                    symbol,
                    lot: 0.01,
                    sl: analysis.sl,
                    tp: analysis.tp
                });
                log(`Trade Result: ${JSON.stringify(tradeResult)}`);
            } else {
                log(`Pending Buy Logic skipped for quick scalp update.`);
            }
        } else if (analysis.bias === "BEARISH" && sellPositions.length < MAX_POSITIONS) {
            if (executionMode === "MARKET") {
                log(`Executing MARKET SELL on ${symbol} (${sellPositions.length + 1}/${MAX_POSITIONS})...`);
                const tradeResult = await sendCommand("OPEN_TRADE", {
                    action: "SELL",
                    symbol,
                    lot: 0.01,
                    sl: analysis.sl,
                    tp: analysis.tp
                });
                log(`Trade Result: ${JSON.stringify(tradeResult)}`);
            } else {
                log(`Pending Sell Logic skipped for quick scalp update.`);
            }
        } else {
            log(`No Trade: Bias ${analysis.bias} but max positions reached or neutral.`);
        }
        log("No new trade (Neutral or Position exists).");
    } catch (err: any) {
        log(`Loop Error: ${err.message}`);
    }
}

// Routes
app.get("/api/logs", (req, res) => res.json(logs));
app.get("/api/analysis", (req, res) => res.json(lastAnalysis));
app.get("/api/symbol", (req, res) => res.json({ symbol: currentSymbol }));

app.post("/api/symbol", (req, res) => {
    const { symbol } = req.body;
    if (symbol && typeof symbol === 'string' && symbol.length > 0) {
        currentSymbol = symbol;
        log(`Symbol changed to ${currentSymbol}`);
        res.json({ status: "Updated", symbol: currentSymbol });
    } else {
        res.status(400).json({ error: "Invalid symbol" });
    }
});

app.post("/api/mode", (req, res) => {
    const { mode } = req.body;
    if (["MARKET", "STOP", "LIMIT"].includes(mode)) {
        executionMode = mode;
        log(`Execution Mode changed to ${executionMode}`);
        res.json({ status: "Updated", mode: executionMode });
    } else {
        res.status(400).json({ error: "Invalid mode" });
    }
});

app.post("/api/ai-model", (req, res) => {
    const { model } = req.body;
    if (["deepseek-chat", "deepseek-reasoner"].includes(model)) {
        currentAIModel = model;
        log(`AI Model changed to ${currentAIModel}`);
        res.json({ status: "Updated", model: currentAIModel });
    } else {
        res.status(400).json({ error: "Invalid model" });
    }
});

// Strategy routes
app.get("/api/strategies", (req, res) => {
    res.json(getStrategyList());
});

app.get("/api/strategy", (req, res) => {
    res.json({ strategy: currentStrategy });
});

app.post("/api/strategy", (req, res) => {
    const { strategy } = req.body;
    const available = getStrategyList().map(s => s.id);
    if (available.includes(strategy)) {
        currentStrategy = strategy;
        log(`Strategy changed to ${currentStrategy}`);
        res.json({ status: "Updated", strategy: currentStrategy });
    } else {
        res.status(400).json({ error: "Invalid strategy" });
    }
});

app.post("/api/check-strategy", async (req, res) => {
    log("[Strategy Check] Asking AI for best strategy...");
    try {
        const symbol = currentSymbol;
        const [data15m, data5m] = await Promise.all([
            sendCommand("GET_DATA", { symbol, timeframe: "M15" }),
            sendCommand("GET_DATA", { symbol, timeframe: "M5" }),
        ]);

        if (data15m.status === "error" || data5m.status === "error") {
            return res.status(500).json({ error: "Failed to fetch market data" });
        }

        const result = await selectBestStrategy(
            symbol, data15m.data, data5m.data, currentAIModel, getStrategyList()
        );
        log(`[Strategy Check] AI recommends: ${result.strategyId} | ${result.reason}`);
        res.json(result);
    } catch (e: any) {
        log(`[Strategy Check] Error: ${e.message}`);
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/test-ai", async (req, res) => {
    log("Testing DeepSeek API...");
    try {
        const result = await analyzeMarket(
            "TEST", [], [], [], "MARKET", currentAIModel, currentStrategy
        );
        log(`AI Test Result: ${result.bias} - ${result.reason}`);
        res.json(result);
    } catch (e: any) {
        log(`AI Test Failed: ${e.message}`);
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/start", async (req, res) => {
    if (isTrading) return res.json({ status: "Already running" });
    isTrading = true;
    log("Trading Loop Started");

    // Run immediately then interval
    tradingLoop();
    tradeInterval = setInterval(tradingLoop, 2 * 60 * 1000); // 2 min

    res.json({ status: "Started" });
});

app.get("/api/status", (req, res) => {
    res.json({
        isTrading, symbol: currentSymbol, mode: executionMode, aiModel: currentAIModel,
        strategy: currentStrategy, autoStrategy: autoStrategyEnabled, autoStrategyInterval: autoStrategyIntervalSec
    });
});

// Auto-Strategy routes
app.get("/api/auto-strategy", (req, res) => {
    res.json({ enabled: autoStrategyEnabled, intervalSec: autoStrategyIntervalSec });
});

app.post("/api/auto-strategy", (req, res) => {
    const { enabled, intervalSec } = req.body;

    if (typeof intervalSec === 'number' && intervalSec >= 30) {
        autoStrategyIntervalSec = Math.floor(intervalSec);
    }

    if (typeof enabled === 'boolean') {
        if (enabled) {
            startAutoStrategy();
        } else {
            stopAutoStrategy();
            log(`[Auto-Strategy] Disabled`);
        }
    } else if (typeof intervalSec === 'number' && autoStrategyEnabled) {
        // Restart timer with new interval
        startAutoStrategy();
    }

    res.json({ status: "Updated", enabled: autoStrategyEnabled, intervalSec: autoStrategyIntervalSec });
});

app.post("/api/stop", (req, res) => {
    isTrading = false;
    if (tradeInterval) clearInterval(tradeInterval);
    log("Trading Loop Stopped");
    res.json({ status: "Stopped" });
});

app.post("/api/close-all", async (req, res) => {
    log("PANIC: Closing ALL Trades!");
    try {
        const result = await sendCommand("CLOSE_ALL");
        log(`Close All Result: ${JSON.stringify(result)}`);
        res.json(result);
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.get("/api/positions", async (req, res) => {
    try {
        const result = await sendCommand("GET_POSITIONS");
        res.json(result);
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.get("/api/performance", async (req, res) => {
    try {
        const result = await sendCommand("GET_PERFORMANCE");
        res.json(result);
    } catch (e: any) {
        res.status(500).json({ error: e.message });
    }
});

app.post("/api/analyze", async (req, res) => {
    log("Manual Analysis Triggered...");
    tradingLoop(true);
    res.json({ status: "Analysis Started" });
});

// Init
startBridge().then(() => {
    app.listen(PORT, () => {
        log(`Server running on http://localhost:${PORT}`);
        log(`Open http://localhost:${PORT} in your browser to monitor.`);
    });
});
