# AI Trading Bot (DeepSeek + MT5)

This is an automated **Scalping Bot** that connects **MetaTrader 5 (MT5)** with **DeepSeek AI** (or Google Vertex AI) to analyze market structure and execute trades.

## 🚀 Features

*   **AI-Powered Analysis**: Uses **DeepSeek V3** to analyze 15M (Trend), 5M (Structure), and 1M (Entry) timeframes.
*   **Scalping Strategy**: Focuses on aggressive scalping with Smart Money Concepts (SMC), Order Blocks, and FVGs.
*   **Configurable Execution**:
    *   **Market**: Instant entry.
    *   **Breakout (Stop)**: Places Buy Stop / Sell Stop orders to catch momentum.
    *   **Pullback (Limit)**: Places Buy Limit / Sell Limit orders for better entries.
*   **Risk Management**:
    *   Auto-calculation of SL/TP based on AI analysis (min 2:1 R:R).
    *   Panic "Close All" button.
    *   Daily Drawdown protection (configurable in code).
*   **Modern Web Dashboard**:
    *   Real-time status & logs.
    *   Manual "Run Analysis" trigger.
    *   Performance Metrics (Win Rate, P/L).
    *   Dropdown for Symbol & Strategy selection.

## 🛠️ Prerequisites

*   **MetaTrader 5 (MT5)**: Must be installed and running.
    *   Enable "Algo Trading" in MT5.
    *   Enable "Allow DLL imports" (if required by your broker, usually not for ZMQ).
*   **Node.js**: v16+
*   **Python**: v3.8+

## 📦 Installation

1.  **Clone the repo:**
    ```bash
    git clone <repo-url>
    cd trading-ai
    ```

2.  **Install Node.js dependencies:**
    ```bash
    npm install
    ```

3.  **Install Python dependencies:**
    ```bash
    pip install -r requirements.txt
    ```
    *(Requirements: `MetaTrader5`, `pandas`, `zmq`, `python-dotenv`)*

4.  **Configure Environment:**
    Create a `.env` file in the root directory:
    ```env
    DEEPSEEK_API_KEY=your_deepseek_api_key_here
    # VERTEX_AI_KEY=... (Optional if using Vertex)
    ```

##  ▶️ Usage

1.  **Open MT5**: Ensure your terminal is open and logged into your broker account.
2.  **Start the Bot**:
    ```bash
    npm start  
    ```
    This command starts:
    *   **Express Server**: http://localhost:3000
    *   **Python Bridge**: Connects to MT5.

3.  **Open Dashboard**: Go to [http://localhost:3000](http://localhost:3000).

4.  **Bot Controls**:
    *   Select **Symbol** (BTCUSD, GOLD.i#, ETHUSD).
    *   Select **Strategy** (Market, Breakout, Pullback).
    *   Click **"Start Trading"** to enable the auto-loop (runs every 2 mins).
    *   Click **"Run Analysis Now"** for a one-off check.

## 🏗️ Architecture

*   **Backend**: Node.js (TypeScript) + Express.
*   **Bridge**: Python script using `MetaTrader5` library & ZeroMQ (ZMQ) for IPC.
*   **AI**: DeepSeek Chat API for market reasoning.

## ⚠️ Disclaimer

Trading involves risk. This bot is for educational purposes. **Use at your own risk.** Always test on a **Demo Account** first.
