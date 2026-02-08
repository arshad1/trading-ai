import express from "express";
import dotenv from "dotenv";
dotenv.config();

import * as zmq from "zeromq";
import { spawn, ChildProcess } from "child_process";
import path from "path";
import { analyzeMarket } from "./ai-client";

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
        // log(`CMD: ${cmd} sending...`);
        await sock.send(JSON.stringify({ command: cmd, ...payload }));
        try {
            const [result] = await sock.receive();
            // log(`CMD: ${cmd} done.`);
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

async function tradingLoop(manual: boolean = false) {
    console.log("Trading Loop");
    if (!isTrading && !manual) return;

    try {
        const symbol = currentSymbol;
        log(`Analyzing ${symbol}...`);

        // 0. Check Existing Positions
        const positions = await sendCommand("GET_POSITIONS");
        const existingPosition = positions.data.find((p: any) => p.symbol === symbol);

        if (existingPosition) {
            log(`Active position detected for ${symbol} (${existingPosition.type}). Analyzing for exit...`);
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

        // 2. Analyze
        const analysis = await analyzeMarket(
            symbol,
            data15m.data,
            data5m.data,
            data1m.data,
            executionMode
        );
        lastAnalysis = analysis;
        log(`Analysis: ${analysis.bias} (@ ${analysis.entry}) Reason: ${analysis.reason}`);

        // 3. Trade Management (Close or Open)
        if (existingPosition) {
            // Check for Exit Signal (Signal Flip)
            const isBuy = existingPosition.type === "BUY";
            const shouldClose = (isBuy && analysis.bias === "BEARISH") || (!isBuy && analysis.bias === "BULLISH");

            if (shouldClose) {
                log(`Signal Flip Detected! Closing ${existingPosition.type} on ${symbol}...`);
                await sendCommand("CLOSE_TRADE", {
                    ticket: existingPosition.ticket,
                    symbol: existingPosition.symbol,
                    type: isBuy ? 0 : 1, // MT5 type: 0=Buy, 1=Sell
                    volume: existingPosition.volume
                });
                log(`Position Closed.`);
                return; // Wait for next cycle
            } else {
                log(`Holding ${existingPosition.type} (Signal matches or Neutral).`);
                return; // Don't open another trade on top
            }
        }

        // 4. Execution (Market vs Pending)
        // Always cancel old pending orders first if we are in pending mode
        if (executionMode !== "MARKET") {
            await sendCommand("CANCEL_PENDING", { symbol });
        }

        if (!existingPosition && (analysis.bias === "BULLISH" || analysis.bias === "BEARISH")) {
            const action = analysis.bias === "BULLISH" ? "BUY" : "SELL";

            if (executionMode === "MARKET") {
                log(`Executing MARKET ${action} on ${symbol}...`);
                const tradeResult = await sendCommand("OPEN_TRADE", {
                    action,
                    symbol,
                    lot: 0.01,
                    sl: analysis.sl,
                    tp: analysis.tp
                });
                log(`Trade Result: ${JSON.stringify(tradeResult)}`);

            } else {
                // PENDING (STOP or LIMIT)
                log(`Placing ${executionMode} Order for ${action} at ${analysis.entry}...`);
                const tradeResult = await sendCommand("OPEN_PENDING", {
                    action,
                    symbol,
                    lot: 0.01,
                    price: analysis.entry,
                    sl: analysis.sl,
                    tp: analysis.tp,
                    type: executionMode // STOP or LIMIT
                });
                log(`Order Result: ${JSON.stringify(tradeResult)}`);
            }
        }

    } catch (err: any) {
        log(`Loop Error: ${err.message}`);
    }
}

// Routes
app.get("/api/logs", (req, res) => res.json(logs));
app.get("/api/analysis", (req, res) => res.json(lastAnalysis));
app.get("/api/symbol", (req, res) => res.json({ symbol: currentSymbol }));

let executionMode = "MARKET"; // MARKET, STOP, LIMIT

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

app.post("/api/test-ai", async (req, res) => {
    log("Testing DeepSeek API...");
    try {
        // Simple prompt to verify connection
        const result = await analyzeMarket(
            "TEST", [], [], [], "MARKET"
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
    res.json({ isTrading, symbol: currentSymbol, mode: executionMode });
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
    // Run logic asynchronously so we don't block response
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
