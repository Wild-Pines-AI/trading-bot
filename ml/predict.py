"""
ML Prediction Service
Called from Node.js to get ML predictions
"""

import sys
import json
import os
import numpy as np
import joblib

# Paths
SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.dirname(SCRIPT_DIR)
MODELS_DIR = os.path.join(PROJECT_DIR, 'data', 'models')

# Load models (cached)
_models = {}

def load_model(name):
    """Load model and scaler"""
    if name in _models:
        return _models[name]

    model_path = os.path.join(MODELS_DIR, f'{name}_model.joblib')
    scaler_path = os.path.join(MODELS_DIR, f'{name}_scaler.joblib')
    meta_path = os.path.join(MODELS_DIR, f'{name}_metadata.json')

    if not os.path.exists(model_path):
        return None

    model = joblib.load(model_path)
    scaler = joblib.load(scaler_path) if os.path.exists(scaler_path) else None

    metadata = {}
    if os.path.exists(meta_path):
        with open(meta_path) as f:
            metadata = json.load(f)

    _models[name] = {
        'model': model,
        'scaler': scaler,
        'metadata': metadata
    }

    return _models[name]

def predict(model_name, features):
    """
    Make prediction using specified model

    Args:
        model_name: Name of model to use
        features: Dict of feature values

    Returns:
        Dict with prediction and probabilities
    """
    model_data = load_model(model_name)
    if model_data is None:
        return {'error': f'Model {model_name} not found'}

    model = model_data['model']
    scaler = model_data['scaler']
    metadata = model_data['metadata']

    # Get feature order from metadata
    feature_names = metadata.get('features', list(features.keys()))

    # Build feature vector
    X = []
    for fname in feature_names:
        if fname in features:
            X.append(features[fname])
        else:
            X.append(0)  # Default for missing features

    X = np.array([X])

    # Scale if scaler exists
    if scaler:
        X = scaler.transform(X)

    # Predict
    prediction = int(model.predict(X)[0])
    probabilities = model.predict_proba(X)[0].tolist()

    return {
        'prediction': prediction,
        'probabilities': probabilities,
        'confidence': max(probabilities),
        'model': model_name
    }

def analyze_signal(features, signal_type):
    """
    Analyze a trading signal using ML

    Args:
        features: Dict of feature values
        signal_type: 'BUY' or 'SELL'

    Returns:
        Dict with recommendation
    """
    # Try to use signal filter model
    result = predict('signal_filter', features)

    if 'error' in result:
        # Fallback to basic model
        result = predict('trading', features)

    if 'error' in result:
        return {'recommendation': 'UNKNOWN', 'confidence': 0}

    # Interpret result
    if len(result['probabilities']) >= 2:
        prob_profitable = result['probabilities'][1] if len(result['probabilities']) > 1 else 0.5
    else:
        prob_profitable = 0.5

    # Recommendation thresholds
    if prob_profitable >= 0.60:
        recommendation = 'STRONG_' + signal_type
    elif prob_profitable >= 0.55:
        recommendation = signal_type
    elif prob_profitable >= 0.45:
        recommendation = 'WEAK_' + signal_type
    else:
        recommendation = 'AVOID'

    return {
        'recommendation': recommendation,
        'confidence': prob_profitable,
        'signal_type': signal_type,
        'probabilities': result['probabilities']
    }

if __name__ == '__main__':
    # Called from command line with JSON input
    if len(sys.argv) < 2:
        print(json.dumps({'error': 'No input provided'}))
        sys.exit(1)

    try:
        input_data = json.loads(sys.argv[1])
        action = input_data.get('action', 'predict')

        if action == 'predict':
            model_name = input_data.get('model', 'signal_filter')
            features = input_data.get('features', {})
            result = predict(model_name, features)

        elif action == 'analyze':
            features = input_data.get('features', {})
            signal_type = input_data.get('signal', 'BUY')
            result = analyze_signal(features, signal_type)

        elif action == 'health':
            # Check if models are available
            models = ['signal_filter', 'trading', 'trading_v2']
            available = []
            for m in models:
                if load_model(m):
                    available.append(m)
            result = {'status': 'ok', 'available_models': available}

        else:
            result = {'error': f'Unknown action: {action}'}

        print(json.dumps(result))

    except Exception as e:
        print(json.dumps({'error': str(e)}))
        sys.exit(1)
