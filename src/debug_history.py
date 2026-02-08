import MetaTrader5 as mt5
from datetime import datetime
import pandas as pd

def debug_history():
    if not mt5.initialize():
        print("initialize() failed")
        return

    from_date = datetime(2024, 1, 1)
    to_date = datetime.now()
    
    # Get all deals
    deals = mt5.history_deals_get(from_date, to_date, group="*")
    mt5.shutdown()
    
    if deals is None:
        print("No deals found.")
        return

    with open("debug_deals.txt", "w") as f:
        f.write(f"Total Deals Found: {len(deals)}\n")
        f.write(f"{'Time':<25} {'Symbol':<10} {'Type':<5} {'Entry':<5} {'Magic':<10} {'Profit':<10} {'Swap':<10} {'Comm':<10} {'Total':<10}\n")
        f.write("-" * 105 + "\n")
        
        calc_ai_profit = 0.0
        calc_all_profit = 0.0
        
        for d in deals:
            # entry=1 is OUT (Exit)
            if d.entry == 1: # Only Exits
                total = d.profit + d.swap + d.commission
                
                type_str = "BUY" if d.type == 1 else "SELL" # For Deals: 0=Buy, 1=Sell ?? Wait. Deal types are different.
                # mt5.DEAL_TYPE_BUY=0, DEAL_TYPE_SELL=1
                
                f.write(f"{datetime.fromtimestamp(d.time)} {d.symbol:<10} {d.type:<5} {d.entry:<5} {d.magic:<10} {d.profit:<10} {d.swap:<10} {d.commission:<10} {total:<10}\n")
                
                calc_all_profit += total
                if d.magic == 234000:
                    calc_ai_profit += total

        f.write("-" * 105 + "\n")
        f.write(f"Calculated AI Profit (Magic 234000): {calc_ai_profit:.2f}\n")
        f.write(f"Calculated ALL Profit (Any Magic): {calc_all_profit:.2f}\n")

if __name__ == "__main__":
    debug_history()
