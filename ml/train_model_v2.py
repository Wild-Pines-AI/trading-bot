"""
ML Model Training v2 - Improved Approach
Focus on probability-based predictions for high-confidence trades only
"""

import json
import os
import numpy as np
import pandas as pd
from datetime import datetime
from sklearn.model_selection import train_test_split, TimeSeriesSplit
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.metrics import classification_report, accuracy_score
import joblib
import warnings
warnings.filterwarnings('ignore')

# Paths
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
FEATURES_DIR = os.path.join(PROJECT_DIR, 'data', 'features')
MODELS_DIR = os.path.join(PROJECT_DIR, 'data', 'models')
os.makedirs(MODELS_DIR, exist_ok=True)

# Extended features
FEATURE_COLUMNS = [
    'closeVsSma20', 'closeVsSma50',
    'rsi14',
    'macd', 'macdSignal', 'macdHistogram',
    'bbPosition',
    'atrPercent',
    'volumeRatio',
    'momentum5', 'momentum10',
    'bodySize', 'upperWick', 'lowerWick', 'isGreen',
    'hour'  # Time of day matters for intraday
]

def load_features(symbol, timeframe):
    """Load feature data"""
    filepath = os.path.join(FEATURES_DIR, f'{symbol}_{timeframe}_features.json')
    if not os.path.exists(filepath):
        return None
    with open(filepath, 'r') as f:
        data = json.load(f)
    return pd.DataFrame(data['features'])

def create_directional_labels(df, lookahead=1):
    """
    Simple directional labels:
    1 = next bar closes higher
    0 = next bar closes lower or same
    """
    df = df.copy()
    df['next_close'] = df['close'].shift(-lookahead)
    df['label'] = (df['next_close'] > df['close']).astype(int)
    return df.dropna()

def train_probability_model(X_train, y_train):
    """Train model optimized for probability calibration"""
    model = RandomForestClassifier(
        n_estimators=500,
        max_depth=8,
        min_samples_split=20,
        min_samples_leaf=10,
        max_features='sqrt',
        class_weight='balanced',
        random_state=42,
        n_jobs=-1,
        oob_score=True  # Out-of-bag score for validation
    )
    model.fit(X_train, y_train)
    return model

def probability_trading_simulation(model, X_test, y_test, df_test, confidence_threshold=0.60):
    """
    Trade only when model is confident
    """
    probs = model.predict_proba(X_test)

    capital = 100000
    position_size = 0.05  # 5% per trade
    trades = []

    for i in range(len(X_test) - 1):
        # Get probabilities
        prob_down = probs[i][0]  # Probability of going down
        prob_up = probs[i][1]    # Probability of going up

        # Only trade if confident
        if prob_up > confidence_threshold:
            # BUY signal
            actual_return = (df_test.iloc[i + 1]['close'] - df_test.iloc[i]['close']) / df_test.iloc[i]['close']
            trade_return = actual_return * position_size
            capital *= (1 + trade_return)
            trades.append({
                'signal': 'BUY',
                'confidence': prob_up,
                'actual_return': actual_return,
                'correct': actual_return > 0
            })
        elif prob_down > confidence_threshold:
            # SELL signal (short)
            actual_return = (df_test.iloc[i + 1]['close'] - df_test.iloc[i]['close']) / df_test.iloc[i]['close']
            trade_return = -actual_return * position_size  # Inverse for short
            capital *= (1 + trade_return)
            trades.append({
                'signal': 'SELL',
                'confidence': prob_down,
                'actual_return': actual_return,
                'correct': actual_return < 0
            })

    if len(trades) == 0:
        return None

    wins = sum(1 for t in trades if t['correct'])

    return {
        'threshold': confidence_threshold,
        'trades': len(trades),
        'wins': wins,
        'win_rate': wins / len(trades) * 100,
        'final_capital': capital,
        'total_return': (capital - 100000) / 100000 * 100
    }

def main():
    print("\n" + "="*60)
    print("ML MODEL TRAINING v2 - PROBABILITY-BASED")
    print("="*60)

    # Load intraday data (better for 0DTE trading)
    print("\n--- Loading Intraday Data ---")
    df = load_features('SPY', '1Min')

    if df is None:
        print("No intraday data found. Using daily data.")
        df = load_features('SPY', '1Day')

    if df is None:
        print("No data found!")
        return

    print(f"Loaded {len(df)} rows")

    # Create directional labels (simpler: up or down next bar)
    print("\n--- Creating Labels ---")
    df = create_directional_labels(df, lookahead=1)

    # Filter to valid features only
    valid_features = [f for f in FEATURE_COLUMNS if f in df.columns]
    df_clean = df.dropna(subset=valid_features)

    print(f"Clean dataset: {len(df_clean)} rows")
    print(f"Up moves: {sum(df_clean['label'] == 1)} ({sum(df_clean['label'] == 1)/len(df_clean)*100:.1f}%)")
    print(f"Down moves: {sum(df_clean['label'] == 0)} ({sum(df_clean['label'] == 0)/len(df_clean)*100:.1f}%)")

    # Time series split
    split_idx = int(len(df_clean) * 0.8)
    train_df = df_clean.iloc[:split_idx]
    test_df = df_clean.iloc[split_idx:]

    X_train = train_df[valid_features].values
    y_train = train_df['label'].values
    X_test = test_df[valid_features].values
    y_test = test_df['label'].values

    print(f"\nTraining: {len(X_train)} | Test: {len(X_test)}")

    # Scale features
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)

    # Train model
    print("\n--- Training Probability Model ---")
    model = train_probability_model(X_train_scaled, y_train)

    # Evaluate
    y_pred = model.predict(X_test_scaled)
    accuracy = accuracy_score(y_test, y_pred)
    print(f"\nModel Accuracy: {accuracy:.4f}")
    print(f"OOB Score: {model.oob_score_:.4f}")

    print("\nClassification Report:")
    print(classification_report(y_test, y_pred, target_names=['DOWN', 'UP']))

    # Feature importance
    print("\nTop 10 Features:")
    importances = model.feature_importances_
    indices = np.argsort(importances)[::-1]
    for i, idx in enumerate(indices[:10]):
        print(f"  {i+1}. {valid_features[idx]}: {importances[idx]:.4f}")

    # Test different confidence thresholds
    print("\n--- Trading Simulation at Different Confidence Levels ---")
    print(f"{'Threshold':<12} {'Trades':<8} {'Wins':<8} {'Win Rate':<10} {'Return':<10}")
    print("-" * 50)

    best_result = None
    best_sharpe_proxy = -999

    for threshold in [0.55, 0.60, 0.65, 0.70, 0.75, 0.80]:
        result = probability_trading_simulation(model, X_test_scaled, y_test, test_df, threshold)
        if result:
            print(f"{threshold:<12.2f} {result['trades']:<8} {result['wins']:<8} {result['win_rate']:<10.1f}% {result['total_return']:<10.2f}%")

            # Track best result (prefer higher win rate with reasonable trades)
            sharpe_proxy = result['win_rate'] * np.log1p(result['trades'])
            if result['trades'] >= 10 and sharpe_proxy > best_sharpe_proxy:
                best_sharpe_proxy = sharpe_proxy
                best_result = result

    if best_result:
        print(f"\nBest configuration: {best_result['threshold']} confidence")
        print(f"  Win Rate: {best_result['win_rate']:.1f}%")
        print(f"  Total Return: {best_result['total_return']:.2f}%")

    # Save model
    print("\n--- Saving Model ---")
    metadata = {
        "version": 2,
        "type": "probability_based",
        "accuracy": float(accuracy),
        "oob_score": float(model.oob_score_),
        "features": valid_features,
        "best_threshold": best_result['threshold'] if best_result else 0.60,
        "training_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "trained_at": datetime.now().isoformat()
    }

    model_path = os.path.join(MODELS_DIR, 'trading_v2_model.joblib')
    scaler_path = os.path.join(MODELS_DIR, 'trading_v2_scaler.joblib')
    meta_path = os.path.join(MODELS_DIR, 'trading_v2_metadata.json')

    joblib.dump(model, model_path)
    joblib.dump(scaler, scaler_path)
    with open(meta_path, 'w') as f:
        json.dump(metadata, f, indent=2)

    print(f"Model saved to: {model_path}")

    # Also train a daily model for comparison
    print("\n--- Training Daily Model ---")
    df_daily = load_features('SPY', '1Day')
    if df_daily is not None:
        df_daily = create_directional_labels(df_daily, lookahead=1)
        valid_daily = [f for f in FEATURE_COLUMNS if f in df_daily.columns and f != 'hour']
        df_daily_clean = df_daily.dropna(subset=valid_daily)

        split_idx = int(len(df_daily_clean) * 0.8)
        X_train_d = df_daily_clean.iloc[:split_idx][valid_daily].values
        y_train_d = df_daily_clean.iloc[:split_idx]['label'].values
        X_test_d = df_daily_clean.iloc[split_idx:][valid_daily].values
        y_test_d = df_daily_clean.iloc[split_idx:]['label'].values

        scaler_d = StandardScaler()
        X_train_d_scaled = scaler_d.fit_transform(X_train_d)
        X_test_d_scaled = scaler_d.transform(X_test_d)

        model_d = train_probability_model(X_train_d_scaled, y_train_d)
        accuracy_d = accuracy_score(y_test_d, model_d.predict(X_test_d_scaled))

        print(f"Daily Model Accuracy: {accuracy_d:.4f}")
        print(f"Daily OOB Score: {model_d.oob_score_:.4f}")

        # Save daily model
        joblib.dump(model_d, os.path.join(MODELS_DIR, 'trading_daily_model.joblib'))
        joblib.dump(scaler_d, os.path.join(MODELS_DIR, 'trading_daily_scaler.joblib'))
        with open(os.path.join(MODELS_DIR, 'trading_daily_metadata.json'), 'w') as f:
            json.dump({
                "version": 2,
                "type": "daily",
                "accuracy": float(accuracy_d),
                "features": valid_daily,
                "trained_at": datetime.now().isoformat()
            }, f, indent=2)

    print("\n" + "="*60)
    print("TRAINING COMPLETE")
    print("="*60)

if __name__ == "__main__":
    main()
