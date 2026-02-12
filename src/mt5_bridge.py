import MetaTrader5 as mt5
import zmq
import json
import os
from datetime import datetime, timedelta
import pandas as pd

# ZeroMQ Context
context = zmq.Context()
socket = context.socket(zmq.REP)
socket.bind("tcp://*:5555")

print("MT5 Bridge Service Started on tcp://*:5555")

def connect_mt5():
    if not mt5.initialize():
        print("initialize() failed, error code =", mt5.last_error())
        return False
    print(f"Connected to MT5: {mt5.terminal_info()}")
    return True

def calculate_indicators(df):
    # RSI (14)
    delta = df['close'].diff()
    gain = (delta.where(delta > 0, 0)).ewm(alpha=1/14, adjust=False).mean()
    loss = (-delta.where(delta < 0, 0)).ewm(alpha=1/14, adjust=False).mean()
    rs = gain / loss
    df['rsi'] = 100 - (100 / (1 + rs))

    # EMA
    df['ema_50'] = df['close'].ewm(span=50, adjust=False).mean()
    df['ema_200'] = df['close'].ewm(span=200, adjust=False).mean()

    # ATR (14)
    high_low = df['high'] - df['low']
    high_close = (df['high'] - df['close'].shift()).abs()
    low_close = (df['low'] - df['close'].shift()).abs()
    tr = pd.concat([high_low, high_close, low_close], axis=1).max(axis=1)
    df['atr'] = tr.ewm(alpha=1/14, adjust=False).mean()

    return df

def get_data(symbol, timeframe_str, n=100):
    # Ensure symbol is visible
    symbol_info = mt5.symbol_info(symbol)
    if not symbol_info:
        print(f"Error: Symbol {symbol} not found")
        return {"error": f"Symbol {symbol} not found"}
        
    if not symbol_info.visible:
        print(f"Symbol {symbol} not visible, attempting to select...")
        if not mt5.symbol_select(symbol, True):
            print(f"Error: Failed to select {symbol}")
            return {"error": f"Symbol {symbol} not visible"}
            
    tf_map = {
        "M1": mt5.TIMEFRAME_M1,
        "M5": mt5.TIMEFRAME_M5,
        "M15": mt5.TIMEFRAME_M15,
        "M30": mt5.TIMEFRAME_M30,
        "H1": mt5.TIMEFRAME_H1,
        "H4": mt5.TIMEFRAME_H4,
        "D1": mt5.TIMEFRAME_D1,
    }
    tf = tf_map.get(timeframe_str)
    if not tf:
        return {"error": "Invalid timeframe"}
    
    rates = mt5.copy_rates_from_pos(symbol, tf, 0, n)
    if rates is None or len(rates) == 0:
        err = mt5.last_error()
        print(f"Error: copy_rates_from_pos failed for {symbol} {timeframe_str}. Error: {err}")
        return {"error": f"Failed to get rates for {symbol}. Error: {err}"}
    
    df = pd.DataFrame(rates)
    # create a 'volume' column that uses real_volume if available, else tick_volume
    df['volume'] = df.apply(lambda row: row['real_volume'] if row['real_volume'] > 0 else row['tick_volume'], axis=1)
    df['time'] = pd.to_datetime(df['time'], unit='s').dt.strftime('%Y-%m-%d %H:%M:%S')
    
    # Calculate Indicators
    df = calculate_indicators(df)
    
    # Fill NaN values (resulting from rolling windows) with 0 or None to avoid JSON errors
    df = df.fillna(0)

    return df.to_dict(orient='records')

def open_trade(action, symbol, lot, sl, tp):
    # Retrieve symbol info to get current price
    symbol_info = mt5.symbol_info(symbol)
    if not symbol_info:
        return {"error": "Symbol not found"}
    
    if not symbol_info.visible:
        if not mt5.symbol_select(symbol, True):
            return {"error": "Symbol not visible"}
            
    order_type = mt5.ORDER_TYPE_BUY if action == "BUY" else mt5.ORDER_TYPE_SELL
    price = mt5.symbol_info_tick(symbol).ask if action == "BUY" else mt5.symbol_info_tick(symbol).bid
    
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": float(lot),
        "type": order_type,
        "price": price,
        "sl": float(sl),
        "tp": float(tp),
        "deviation": 20,
        "magic": 234000,
        "comment": "AI-Agent-Trade",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    
    result = mt5.order_send(request)
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"error": f"Order failed: {result.comment}, retcode={result.retcode}"}
    
    return {"status": "Order Placed", "ticket": result.order}

def open_pending_order(action, symbol, lot, price, sl, tp, type_str):
    # type_str: "STOP" or "LIMIT"
    # action: "BUY" or "SELL"
    
    symbol_info = mt5.symbol_info(symbol)
    if not symbol_info: return {"error": "Symbol not found"}
    
    order_type = 0
    if action == "BUY":
        order_type = mt5.ORDER_TYPE_BUY_STOP if type_str == "STOP" else mt5.ORDER_TYPE_BUY_LIMIT
    else:
        order_type = mt5.ORDER_TYPE_SELL_STOP if type_str == "STOP" else mt5.ORDER_TYPE_SELL_LIMIT
        
    request = {
        "action": mt5.TRADE_ACTION_PENDING,
        "symbol": symbol,
        "volume": float(lot),
        "type": order_type,
        "price": float(price),
        "sl": float(sl),
        "tp": float(tp),
        "deviation": 20,
        "magic": 234000,
        "comment": f"AI-{type_str}",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_RETURN, # Return for pending
    }
    
    result = mt5.order_send(request)
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"error": f"Pending Order failed: {result.comment}"}
        
    return {"status": "Pending Placed", "ticket": result.order}

def cancel_pending_orders(symbol):
    orders = mt5.orders_get(symbol=symbol)
    if orders is None: return {"status": "No orders"}
    
    count = 0
    for order in orders:
        if order.magic == 234000:
            request = {
                "action": mt5.TRADE_ACTION_REMOVE,
                "order": order.ticket,
                "symbol": symbol,
                "magic": 234000
            }
            res = mt5.order_send(request)
            if res.retcode == mt5.TRADE_RETCODE_DONE:
                count += 1
                
    return {"status": f"Cancelled {count} pending orders"}

def close_all_positions():
    positions = mt5.positions_get()
    if positions is None:
        return {"error": "No positions found or error"}
        
    count = 0
    for pos in positions:
        request = {
            "action": mt5.TRADE_ACTION_DEAL,
            "symbol": pos.symbol,
            "volume": pos.volume,
            "type": mt5.ORDER_TYPE_SELL if pos.type == mt5.ORDER_TYPE_BUY else mt5.ORDER_TYPE_BUY,
            "position": pos.ticket,
            "price": mt5.symbol_info_tick(pos.symbol).bid if pos.type == mt5.ORDER_TYPE_BUY else mt5.symbol_info_tick(pos.symbol).ask,
            "deviation": 20,
            "magic": 234000,
            "comment": "AI-Panic-Close",
            "type_time": mt5.ORDER_TIME_GTC,
            "type_filling": mt5.ORDER_FILLING_IOC,
        }
        res = mt5.order_send(request)
        if res.retcode == mt5.TRADE_RETCODE_DONE:
            count += 1
            
    return {"status": f"Closed {count} positions"}

def get_positions():
    positions = mt5.positions_get()
    if positions is None:
        return []
        
    data = []
    for pos in positions:
        data.append({
            "ticket": pos.ticket,
            "symbol": pos.symbol,
            "type": "BUY" if pos.type == mt5.ORDER_TYPE_BUY else "SELL",
            "volume": pos.volume,
            "open_price": pos.price_open,
            "current_price": pos.price_current,
            "sl": pos.sl,
            "tp": pos.tp,
            "profit": pos.profit,
            "time": datetime.fromtimestamp(pos.time).strftime('%Y-%m-%d %H:%M:%S')
        })
    return data

def close_trade(ticket, symbol, type_op, volume):
    request = {
        "action": mt5.TRADE_ACTION_DEAL,
        "symbol": symbol,
        "volume": float(volume),
        "type": mt5.ORDER_TYPE_SELL if type_op == 0 else mt5.ORDER_TYPE_BUY, # 0 is BUY, so we SELL to close
        "position": int(ticket),
        "price": mt5.symbol_info_tick(symbol).bid if type_op == 0 else mt5.symbol_info_tick(symbol).ask,
        "deviation": 20,
        "magic": 234000,
        "comment": "AI-Close",
        "type_time": mt5.ORDER_TIME_GTC,
        "type_filling": mt5.ORDER_FILLING_IOC,
    }
    result = mt5.order_send(request)
    if result.retcode != mt5.TRADE_RETCODE_DONE:
        return {"error": f"Close failed: {result.comment}"}
    return {"status": "Closed", "ticket": result.order}

def get_performance():
    # Fetch all deals from 2024 onwards (or practically "all")
    from_date = datetime(2024, 1, 1)
    # Use future date to handle server timezone differences
    to_date = datetime.now() + timedelta(days=1)
    
    # Filter by Magic Number 234000
    deals = mt5.history_deals_get(from_date, to_date, group="*")
    
    if deals is None:
        return {"total_profit": 0.0, "total_trades": 0, "win_rate": 0.0}
        
    ai_deals = [d for d in deals if d.magic == 234000 and d.entry == mt5.DEAL_ENTRY_OUT] # Only closed deals (OUT)
    
    if not ai_deals:
        return {"total_profit": 0.0, "total_trades": 0, "win_rate": 0.0}

    total_profit = sum(d.profit for d in ai_deals) + sum(d.swap for d in ai_deals) + sum(d.commission for d in ai_deals)
    total_trades = len(ai_deals)
    winning_trades = len([d for d in ai_deals if d.profit > 0])
    win_rate = (winning_trades / total_trades * 100) if total_trades > 0 else 0.0
    
    return {
        "total_profit": round(total_profit, 2),
        "total_trades": total_trades,
        "win_rate": round(win_rate, 2)
    }

if __name__ == "__main__":
    if connect_mt5():
        while True:
            try:
                message = socket.recv_json()
                cmd = message.get("command")
                print(f"Received command: {cmd}")
                
                response = {"status": "error", "message": "Unknown command"}
                
                if cmd == "GET_DATA":
                    data = get_data(message["symbol"], message["timeframe"], message.get("count", 100))
                    # print(data)
                    if isinstance(data, dict) and "error" in data:
                        response = {"status": "error", "message": data["error"]}
                    else:
                        response = {"status": "success", "data": data}
                    
                elif cmd == "OPEN_TRADE":
                    res = open_trade(message["action"], message["symbol"], message["lot"], message["sl"], message["tp"])
                    response = res if "error" not in res else {"status": "error", "message": res["error"]}

                elif cmd == "OPEN_PENDING":
                    res = open_pending_order(message["action"], message["symbol"], message["lot"], message["price"], message["sl"], message["tp"], message["type"])
                    response = res if "error" not in res else {"status": "error", "message": res["error"]}

                elif cmd == "CANCEL_PENDING":
                    res = cancel_pending_orders(message["symbol"])
                    response = res

                elif cmd == "CLOSE_TRADE":
                    res = close_trade(message["ticket"], message["symbol"], message["type"], message["volume"])
                    response = res if "error" not in res else {"status": "error", "message": res["error"]}
                    
                elif cmd == "CLOSE_ALL":
                    res = close_all_positions()
                    response = res
                    
                elif cmd == "GET_POSITIONS":
                    data = get_positions()
                    response = {"status": "success", "data": data}

                elif cmd == "GET_PERFORMANCE":
                    data = get_performance()
                    response = {"status": "success", "data": data}
                    
                socket.send_json(response)
            except Exception as e:
                print(f"Error processing message: {e}")
                socket.send_json({"status": "error", "message": str(e)})
