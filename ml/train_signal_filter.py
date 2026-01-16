"""
ML Signal Filter Model
Instead of predicting direction, predict if a momentum signal will be profitable
This filters out bad momentum signals
"""

import json
import os
import numpy as np
import pandas as pd
from datetime import datetime
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.metrics import classification_report, accuracy_score, precision_score, recall_score
import joblib
import warnings
warnings.filterwarnings('ignore')

# Paths
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
FEATURES_DIR = os.path.join(PROJECT_DIR, 'data', 'features')
MODELS_DIR = os.path.join(PROJECT_DIR, 'data', 'models')
os.makedirs(MODELS_DIR, exist_ok=True)

# Features
FEATURE_COLUMNS = [
    'closeVsSma20', 'closeVsSma50',
    'rsi14',
    'macd', 'macdSignal', 'macdHistogram',
    'bbPosition',
    'atrPercent',
    'volumeRatio',
    'momentum5', 'momentum10',
    'isGreen'
]

def load_features(symbol, timeframe):
    filepath = os.path.join(FEATURES_DIR, f'{symbol}_{timeframe}_features.json')
    if not os.path.exists(filepath):
        return None
    with open(filepath, 'r') as f:
        data = json.load(f)
    return pd.DataFrame(data['features'])

def generate_momentum_signals(df):
    """
    Generate momentum signals (mimics our bot logic)
    Returns: DataFrame with signal column
    """
    df = df.copy()
    df['signal'] = 0  # 0 = no signal

    # BUY signal: positive momentum + green candle
    buy_mask = (df['momentum5'] > 0.03) & (df['isGreen'] == 1)
    df.loc[buy_mask, 'signal'] = 1

    # SELL signal: negative momentum + red candle
    sell_mask = (df['momentum5'] < -0.03) & (df['isGreen'] == 0)
    df.loc[sell_mask, 'signal'] = -1

    return df

def label_signal_outcomes(df, lookahead=5, profit_target=0.02, stop_loss=0.05):
    """
    Label whether a signal was profitable
    1 = signal led to profit target hit before stop loss
    0 = signal led to stop loss hit or neither
    """
    df = df.copy()
    df['signal_profitable'] = 0

    for i in range(len(df) - lookahead):
        if df.iloc[i]['signal'] == 0:
            continue  # No signal, skip

        entry_price = df.iloc[i]['close']
        signal_type = df.iloc[i]['signal']

        # Look at next N bars
        for j in range(1, lookahead + 1):
            if i + j >= len(df):
                break

            future_high = df.iloc[i + j]['high']
            future_low = df.iloc[i + j]['low']

            if signal_type == 1:  # BUY signal
                # Check if profit target hit
                profit_pct = (future_high - entry_price) / entry_price
                loss_pct = (entry_price - future_low) / entry_price

                if profit_pct >= profit_target:
                    df.iloc[i, df.columns.get_loc('signal_profitable')] = 1
                    break
                elif loss_pct >= stop_loss:
                    df.iloc[i, df.columns.get_loc('signal_profitable')] = 0
                    break

            elif signal_type == -1:  # SELL signal (short)
                profit_pct = (entry_price - future_low) / entry_price
                loss_pct = (future_high - entry_price) / entry_price

                if profit_pct >= profit_target:
                    df.iloc[i, df.columns.get_loc('signal_profitable')] = 1
                    break
                elif loss_pct >= stop_loss:
                    df.iloc[i, df.columns.get_loc('signal_profitable')] = 0
                    break

    return df

def main():
    print("\n" + "="*60)
    print("ML SIGNAL FILTER MODEL")
    print("Predicting which momentum signals will be profitable")
    print("="*60)

    # Load daily data (better for swing trading signals)
    print("\n--- Loading Data ---")
    df = load_features('SPY', '1Day')

    if df is None:
        print("No data found!")
        return

    print(f"Loaded {len(df)} rows")

    # Generate momentum signals
    print("\n--- Generating Momentum Signals ---")
    df = generate_momentum_signals(df)

    signal_count = sum(df['signal'] != 0)
    print(f"Total signals generated: {signal_count}")
    print(f"  BUY signals: {sum(df['signal'] == 1)}")
    print(f"  SELL signals: {sum(df['signal'] == -1)}")

    # Label signal outcomes
    print("\n--- Labeling Signal Outcomes ---")
    df = label_signal_outcomes(df, lookahead=10, profit_target=0.02, stop_loss=0.05)

    # Filter to only rows with signals
    signal_df = df[df['signal'] != 0].copy()
    print(f"Signals with outcomes: {len(signal_df)}")
    print(f"  Profitable: {sum(signal_df['signal_profitable'] == 1)} ({sum(signal_df['signal_profitable'] == 1)/len(signal_df)*100:.1f}%)")
    print(f"  Not profitable: {sum(signal_df['signal_profitable'] == 0)} ({sum(signal_df['signal_profitable'] == 0)/len(signal_df)*100:.1f}%)")

    if len(signal_df) < 50:
        print("\nNot enough signals to train. Adjusting thresholds...")
        # Relax momentum threshold
        df['signal'] = 0
        buy_mask = (df['momentum5'] > 0.01) & (df['isGreen'] == 1)
        df.loc[buy_mask, 'signal'] = 1
        sell_mask = (df['momentum5'] < -0.01) & (df['isGreen'] == 0)
        df.loc[sell_mask, 'signal'] = -1

        df = label_signal_outcomes(df, lookahead=10, profit_target=0.015, stop_loss=0.03)
        signal_df = df[df['signal'] != 0].copy()
        print(f"After relaxing: {len(signal_df)} signals")

    # Prepare features
    valid_features = [f for f in FEATURE_COLUMNS if f in signal_df.columns]
    signal_df_clean = signal_df.dropna(subset=valid_features + ['signal_profitable'])

    if len(signal_df_clean) < 30:
        print("Still not enough data. Using all data with synthetic labels.")
        # Fallback: use all data, label based on next-day return
        df['signal_profitable'] = (df['close'].shift(-5) > df['close']).astype(int)
        signal_df_clean = df.dropna(subset=valid_features + ['signal_profitable'])

    print(f"\nFinal dataset: {len(signal_df_clean)} samples")

    # Split data (time-series respecting)
    split_idx = int(len(signal_df_clean) * 0.7)
    train_df = signal_df_clean.iloc[:split_idx]
    test_df = signal_df_clean.iloc[split_idx:]

    X_train = train_df[valid_features].values
    y_train = train_df['signal_profitable'].values
    X_test = test_df[valid_features].values
    y_test = test_df['signal_profitable'].values

    print(f"Training: {len(X_train)} | Test: {len(X_test)}")

    # Scale
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)

    # Train model
    print("\n--- Training Signal Filter Model ---")
    model = RandomForestClassifier(
        n_estimators=300,
        max_depth=6,
        min_samples_split=10,
        min_samples_leaf=5,
        class_weight='balanced',
        random_state=42,
        n_jobs=-1
    )
    model.fit(X_train_scaled, y_train)

    # Evaluate
    y_pred = model.predict(X_test_scaled)
    y_proba = model.predict_proba(X_test_scaled)[:, 1]

    accuracy = accuracy_score(y_test, y_pred)
    precision = precision_score(y_test, y_pred, zero_division=0)
    recall = recall_score(y_test, y_pred, zero_division=0)

    print(f"\nModel Performance:")
    print(f"  Accuracy: {accuracy:.4f}")
    print(f"  Precision: {precision:.4f} (% of predicted wins that were actually wins)")
    print(f"  Recall: {recall:.4f} (% of actual wins we caught)")

    print("\nClassification Report:")
    print(classification_report(y_test, y_pred, target_names=['Bad Signal', 'Good Signal']))

    # Feature importance
    print("\nTop Features for Signal Quality:")
    importances = model.feature_importances_
    indices = np.argsort(importances)[::-1]
    for i, idx in enumerate(indices[:10]):
        print(f"  {i+1}. {valid_features[idx]}: {importances[idx]:.4f}")

    # Simulate filtering
    print("\n--- Simulation: Trading Only High-Confidence Signals ---")
    print(f"{'Threshold':<12} {'Signals':<10} {'Precision':<12} {'Expected Edge':<15}")
    print("-" * 50)

    for threshold in [0.50, 0.55, 0.60, 0.65, 0.70, 0.75]:
        high_conf_mask = y_proba >= threshold
        if sum(high_conf_mask) > 0:
            filtered_precision = sum(y_test[high_conf_mask]) / sum(high_conf_mask)
            # Edge = precision - 0.5 (vs random)
            edge = (filtered_precision - 0.5) * 100
            print(f"{threshold:<12.2f} {sum(high_conf_mask):<10} {filtered_precision:<12.2%} {edge:+.1f}%")

    # Save model
    print("\n--- Saving Model ---")
    metadata = {
        "version": "signal_filter",
        "purpose": "Filter momentum signals by profitability likelihood",
        "accuracy": float(accuracy),
        "precision": float(precision),
        "recall": float(recall),
        "features": valid_features,
        "recommended_threshold": 0.55,
        "training_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "trained_at": datetime.now().isoformat()
    }

    model_path = os.path.join(MODELS_DIR, 'signal_filter_model.joblib')
    scaler_path = os.path.join(MODELS_DIR, 'signal_filter_scaler.joblib')
    meta_path = os.path.join(MODELS_DIR, 'signal_filter_metadata.json')

    joblib.dump(model, model_path)
    joblib.dump(scaler, scaler_path)
    with open(meta_path, 'w') as f:
        json.dump(metadata, f, indent=2)

    print(f"Model saved to: {model_path}")

    print("\n" + "="*60)
    print("SIGNAL FILTER MODEL COMPLETE")
    print("="*60)
    print("\nUsage in bot:")
    print("1. Generate momentum signal (BUY/SELL)")
    print("2. Pass features to signal filter model")
    print("3. Only execute trade if filter probability > threshold")
    print("4. This reduces bad trades while keeping good ones")

if __name__ == "__main__":
    main()
