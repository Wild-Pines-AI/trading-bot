"""
ML Model Training for Trading Bot
Trains classification models to predict BUY/SELL/HOLD signals
"""

import json
import os
import numpy as np
import pandas as pd
from datetime import datetime
from sklearn.model_selection import train_test_split, cross_val_score, TimeSeriesSplit
from sklearn.preprocessing import StandardScaler
from sklearn.ensemble import RandomForestClassifier, GradientBoostingClassifier
from sklearn.metrics import classification_report, confusion_matrix, accuracy_score
from sklearn.utils.class_weight import compute_class_weight
import joblib
import warnings
warnings.filterwarnings('ignore')

# Paths
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
FEATURES_DIR = os.path.join(PROJECT_DIR, 'data', 'features')
MODELS_DIR = os.path.join(PROJECT_DIR, 'data', 'models')

# Ensure models directory exists
os.makedirs(MODELS_DIR, exist_ok=True)

# Features to use for training
FEATURE_COLUMNS = [
    'closeVsSma20', 'closeVsSma50',
    'rsi14',
    'macd', 'macdSignal', 'macdHistogram',
    'bbPosition',
    'atrPercent',
    'volumeRatio',
    'momentum5', 'momentum10',
    'bodySize', 'upperWick', 'lowerWick', 'isGreen'
]

def load_features(symbol, timeframe):
    """Load feature data from JSON file"""
    filepath = os.path.join(FEATURES_DIR, f'{symbol}_{timeframe}_features.json')

    if not os.path.exists(filepath):
        print(f"Feature file not found: {filepath}")
        return None

    with open(filepath, 'r') as f:
        data = json.load(f)

    df = pd.DataFrame(data['features'])
    print(f"Loaded {len(df)} rows from {symbol}_{timeframe}")
    return df

def prepare_dataset(df, lookahead=5, threshold=0.01):
    """
    Prepare dataset for ML training

    Args:
        df: DataFrame with features
        lookahead: Number of bars to look ahead for labeling
        threshold: Price change threshold for BUY/SELL (1% = 0.01)

    Returns:
        X: Feature matrix
        y: Labels (1=BUY, 0=HOLD, -1=SELL)
    """
    # Create labels based on future price movement
    df = df.copy()
    df['future_close'] = df['close'].shift(-lookahead)
    df['future_return'] = (df['future_close'] - df['close']) / df['close']

    # Label: 1 = BUY (price goes up), -1 = SELL (price goes down), 0 = HOLD
    df['label'] = 0  # Default HOLD
    df.loc[df['future_return'] > threshold, 'label'] = 1   # BUY
    df.loc[df['future_return'] < -threshold, 'label'] = -1  # SELL

    # Drop rows with NaN (beginning and end)
    df = df.dropna(subset=FEATURE_COLUMNS + ['label'])

    # Select features
    X = df[FEATURE_COLUMNS].values
    y = df['label'].values

    return X, y, df

def train_random_forest(X_train, y_train, class_weights=None):
    """Train Random Forest classifier"""
    model = RandomForestClassifier(
        n_estimators=200,
        max_depth=10,
        min_samples_split=10,
        min_samples_leaf=5,
        class_weight=class_weights,
        random_state=42,
        n_jobs=-1
    )
    model.fit(X_train, y_train)
    return model

def train_gradient_boosting(X_train, y_train, sample_weights=None):
    """Train Gradient Boosting classifier"""
    model = GradientBoostingClassifier(
        n_estimators=100,
        max_depth=5,
        learning_rate=0.1,
        min_samples_split=10,
        min_samples_leaf=5,
        random_state=42
    )
    model.fit(X_train, y_train, sample_weight=sample_weights)
    return model

def evaluate_model(model, X_test, y_test, name="Model"):
    """Evaluate model performance"""
    y_pred = model.predict(X_test)

    print(f"\n{'='*50}")
    print(f"{name} Evaluation")
    print('='*50)

    accuracy = accuracy_score(y_test, y_pred)
    print(f"Accuracy: {accuracy:.4f}")

    print("\nClassification Report:")
    print(classification_report(y_test, y_pred, target_names=['SELL', 'HOLD', 'BUY']))

    print("\nConfusion Matrix:")
    print(confusion_matrix(y_test, y_pred))

    return accuracy, y_pred

def get_feature_importance(model, feature_names):
    """Get feature importance from model"""
    importances = model.feature_importances_
    indices = np.argsort(importances)[::-1]

    print("\nFeature Importance:")
    for i, idx in enumerate(indices[:10]):
        print(f"  {i+1}. {feature_names[idx]}: {importances[idx]:.4f}")

    return dict(zip(feature_names, importances))

def save_model(model, scaler, name, metadata):
    """Save model and scaler to disk"""
    model_path = os.path.join(MODELS_DIR, f'{name}_model.joblib')
    scaler_path = os.path.join(MODELS_DIR, f'{name}_scaler.joblib')
    meta_path = os.path.join(MODELS_DIR, f'{name}_metadata.json')

    joblib.dump(model, model_path)
    joblib.dump(scaler, scaler_path)

    with open(meta_path, 'w') as f:
        json.dump(metadata, f, indent=2)

    print(f"\nModel saved to: {model_path}")
    return model_path

def main():
    print("\n" + "="*60)
    print("ML MODEL TRAINING FOR TRADING BOT")
    print("="*60)

    # Load data
    print("\n--- Loading Data ---")
    spy_daily = load_features('SPY', '1Day')
    spy_intraday = load_features('SPY', '1Min')

    if spy_daily is None:
        print("No data found. Run feature-engine.js first.")
        return

    # Prepare dataset (using daily data for now)
    print("\n--- Preparing Dataset ---")

    # For daily: look ahead 5 days, 2% threshold
    X_daily, y_daily, df_daily = prepare_dataset(spy_daily, lookahead=5, threshold=0.02)

    # For intraday: look ahead 30 bars (30 min), 0.5% threshold
    if spy_intraday is not None:
        X_intraday, y_intraday, df_intraday = prepare_dataset(spy_intraday, lookahead=30, threshold=0.005)

    print(f"\nDaily dataset: {len(X_daily)} samples")
    print(f"  BUY:  {sum(y_daily == 1)} ({sum(y_daily == 1)/len(y_daily)*100:.1f}%)")
    print(f"  HOLD: {sum(y_daily == 0)} ({sum(y_daily == 0)/len(y_daily)*100:.1f}%)")
    print(f"  SELL: {sum(y_daily == -1)} ({sum(y_daily == -1)/len(y_daily)*100:.1f}%)")

    # Use time-series split (respect temporal order)
    print("\n--- Splitting Data (Time Series Split) ---")
    split_idx = int(len(X_daily) * 0.8)
    X_train, X_test = X_daily[:split_idx], X_daily[split_idx:]
    y_train, y_test = y_daily[:split_idx], y_daily[split_idx:]

    print(f"Training set: {len(X_train)} samples")
    print(f"Test set: {len(X_test)} samples")

    # Scale features
    print("\n--- Scaling Features ---")
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)

    # Handle class imbalance
    classes = np.unique(y_train)
    class_weights = compute_class_weight('balanced', classes=classes, y=y_train)
    class_weight_dict = dict(zip(classes, class_weights))
    print(f"Class weights: {class_weight_dict}")

    # Train Random Forest
    print("\n--- Training Random Forest ---")
    rf_model = train_random_forest(X_train_scaled, y_train, class_weight_dict)
    rf_accuracy, rf_pred = evaluate_model(rf_model, X_test_scaled, y_test, "Random Forest")
    rf_importance = get_feature_importance(rf_model, FEATURE_COLUMNS)

    # Train Gradient Boosting
    print("\n--- Training Gradient Boosting ---")
    # Create sample weights from class weights
    sample_weights = np.array([class_weight_dict[y] for y in y_train])
    gb_model = train_gradient_boosting(X_train_scaled, y_train, sample_weights)
    gb_accuracy, gb_pred = evaluate_model(gb_model, X_test_scaled, y_test, "Gradient Boosting")
    gb_importance = get_feature_importance(gb_model, FEATURE_COLUMNS)

    # Cross-validation
    print("\n--- Cross-Validation (5-Fold Time Series) ---")
    tscv = TimeSeriesSplit(n_splits=5)

    rf_cv_scores = cross_val_score(rf_model, X_train_scaled, y_train, cv=tscv, scoring='accuracy')
    print(f"Random Forest CV: {rf_cv_scores.mean():.4f} (+/- {rf_cv_scores.std()*2:.4f})")

    gb_cv_scores = cross_val_score(gb_model, X_train_scaled, y_train, cv=tscv, scoring='accuracy')
    print(f"Gradient Boosting CV: {gb_cv_scores.mean():.4f} (+/- {gb_cv_scores.std()*2:.4f})")

    # Select best model
    print("\n--- Model Selection ---")
    if rf_accuracy > gb_accuracy:
        best_model = rf_model
        best_name = "random_forest"
        best_accuracy = rf_accuracy
        best_importance = rf_importance
        print(f"Best model: Random Forest (accuracy: {rf_accuracy:.4f})")
    else:
        best_model = gb_model
        best_name = "gradient_boosting"
        best_accuracy = gb_accuracy
        best_importance = gb_importance
        print(f"Best model: Gradient Boosting (accuracy: {gb_accuracy:.4f})")

    # Save best model
    metadata = {
        "name": best_name,
        "accuracy": float(best_accuracy),
        "features": FEATURE_COLUMNS,
        "training_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "class_distribution": {
            "buy": int(sum(y_train == 1)),
            "hold": int(sum(y_train == 0)),
            "sell": int(sum(y_train == -1))
        },
        "feature_importance": {k: float(v) for k, v in best_importance.items()},
        "trained_at": datetime.now().isoformat(),
        "lookahead_bars": 5,
        "threshold": 0.02
    }

    save_model(best_model, scaler, "trading", metadata)

    # Also save both models for comparison
    save_model(rf_model, scaler, "random_forest", {**metadata, "name": "random_forest", "accuracy": float(rf_accuracy)})
    save_model(gb_model, scaler, "gradient_boosting", {**metadata, "name": "gradient_boosting", "accuracy": float(gb_accuracy)})

    # Trading simulation on test set
    print("\n--- Trading Simulation on Test Set ---")
    simulate_trading(y_test, rf_pred, "Random Forest")
    simulate_trading(y_test, gb_pred, "Gradient Boosting")

    print("\n" + "="*60)
    print("TRAINING COMPLETE")
    print("="*60)
    print(f"\nModels saved to: {MODELS_DIR}")
    print("Next: Run 'node lib/ml-predictor.js' to test predictions")

def simulate_trading(y_true, y_pred, name):
    """Simulate trading based on predictions"""
    capital = 100000
    position = 0
    trades = 0
    wins = 0

    for i in range(len(y_true)):
        pred = y_pred[i]
        actual = y_true[i]

        # Only trade on non-HOLD predictions
        if pred != 0 and position == 0:
            position = pred  # 1 = long, -1 = short
            trades += 1

            # Check if prediction was correct
            if pred == actual:
                wins += 1
                capital *= 1.02  # 2% gain
            else:
                capital *= 0.99  # 1% loss (tighter stop)

            position = 0  # Close position

    win_rate = (wins / trades * 100) if trades > 0 else 0
    total_return = ((capital - 100000) / 100000) * 100

    print(f"\n{name} Trading Simulation:")
    print(f"  Trades: {trades}")
    print(f"  Wins: {wins}")
    print(f"  Win Rate: {win_rate:.1f}%")
    print(f"  Final Capital: ${capital:,.2f}")
    print(f"  Total Return: {total_return:.2f}%")

if __name__ == "__main__":
    main()
