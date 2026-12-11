
import math


RISK_LEVELS = {
    "Low": 1,
    "Moderate": 2,
    "High": 3,
    "Severe": 4,
    "No Travel": 5,
}


def validate_values(values):
    """Validate that all inputs are finite and non-negative."""

    for value in values:
        if not math.isfinite(value):
            raise ValueError(
                "Weather values and load weight must be valid numbers."
            )

        if value < 0:
            raise ValueError(
                "Weather values and load weight cannot be negative."
            )


def classify_wind(wind_mph):
    if wind_mph < 25:
        return "Low"
    elif wind_mph < 35:
        return "Moderate"
    elif wind_mph < 45:
        return "High"
    elif wind_mph < 55:
        return "Severe"

    return "No Travel"


def classify_rain(rain_in_hr):
    if rain_in_hr < 0.10:
        return "Low"
    elif rain_in_hr < 0.25:
        return "Moderate"
    elif rain_in_hr < 0.50:
        return "High"
    elif rain_in_hr <= 1.00:
        return "Severe"

    return "No Travel"


def classify_snow(snow_in_hr):
    if snow_in_hr < 0.5:
        return "Low"
    elif snow_in_hr < 1.0:
        return "Moderate"
    elif snow_in_hr < 2.0:
        return "High"
    elif snow_in_hr <= 3.0:
        return "Severe"

    return "No Travel"


def calculate_checkpoint_risk(
    wind_mph,
    rain_in_hr,
    snow_in_hr,
    load_weight_lb
):
    """Calculate the highest weather-related truck risk."""

    values = [
        wind_mph,
        rain_in_hr,
        snow_in_hr,
        load_weight_lb
    ]

    validate_values(values)

    wind_risk = classify_wind(wind_mph)
    rain_risk = classify_rain(rain_in_hr)
    snow_risk = classify_snow(snow_in_hr)

    risks = {
        "wind": wind_risk,
        "rain": rain_risk,
        "snow": snow_risk,
    }

    reasons = []

    # Additional truck load rules
    if wind_mph >= 55:
        reasons.append(
            "Wind is 55 mph or higher. No Travel risk applies."
        )

    elif 45 <= wind_mph < 55 and load_weight_lb > 30000:
        risks["wind"] = "No Travel"
        reasons.append(
            "Wind is 45-54 mph and load exceeds 30,000 lb."
        )

    elif 35 <= wind_mph < 45 and load_weight_lb > 40000:
        risks["wind"] = "Severe"
        reasons.append(
            "Wind is 35-44 mph and load exceeds 40,000 lb."
        )

    # Select the highest individual risk
    overall_risk = max(
        risks.values(),
        key=lambda risk: RISK_LEVELS[risk]
    )

    if not reasons:
        reasons.append(
            "Risk calculated from weather conditions."
        )

    return {
        "wind_mph": wind_mph,
        "rain_in_hr": rain_in_hr,
        "snow_in_hr": snow_in_hr,
        "load_weight_lb": load_weight_lb,
        "individual_risks": risks,
        "overall_risk": overall_risk,
        "risk_score": RISK_LEVELS[overall_risk],
        "is_no_travel": overall_risk == "No Travel",
        "reasons": reasons,
    }
