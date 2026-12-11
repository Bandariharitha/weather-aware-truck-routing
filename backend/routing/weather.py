import math
import time
import requests

from datetime import datetime, timedelta, timezone

from .risk import calculate_checkpoint_risk


WEATHER_URL = "https://api.open-meteo.com/v1/forecast"
FORECAST_HOURS = 48


def calculate_distance(coord1, coord2):
    """Calculate distance between two [longitude, latitude] points."""
    lon1, lat1 = coord1
    lon2, lat2 = coord2

    radius = 3958.8
    lat1 = math.radians(lat1)
    lat2 = math.radians(lat2)
    dlat = lat2 - lat1
    dlon = math.radians(lon2 - lon1)

    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1)
        * math.cos(lat2)
        * math.sin(dlon / 2) ** 2
    )

    return radius * 2 * math.atan2(
        math.sqrt(a), math.sqrt(1 - a)
    )


def get_checkpoint_coordinates(coordinates, interval_miles):
    """Find route coordinates at the requested distance interval."""

    if interval_miles not in [10, 25, 50]:
        raise ValueError(
            "Checkpoint interval must be 10, 25, or 50 miles."
        )

    if len(coordinates) < 2:
        raise ValueError(
            "Route must contain at least two coordinates."
        )

    segment_distances = []
    total_distance = 0

    for index in range(len(coordinates) - 1):
        distance = calculate_distance(
            coordinates[index],
            coordinates[index + 1]
        )
        segment_distances.append(distance)
        total_distance += distance

    if total_distance <= 0:
        raise ValueError("Route distance must be greater than zero.")

    checkpoints = []

    target_distances = list(
        range(interval_miles, int(total_distance), interval_miles)
    )
    target_distances.append(total_distance)

    for target in target_distances:
        travelled = 0

        for index, segment_distance in enumerate(segment_distances):
            if travelled + segment_distance >= target:
                remaining = target - travelled

                fraction = (
                    remaining / segment_distance
                    if segment_distance > 0 else 0
                )

                start = coordinates[index]
                end = coordinates[index + 1]

                longitude = start[0] + (
                    end[0] - start[0]
                ) * fraction

                latitude = start[1] + (
                    end[1] - start[1]
                ) * fraction

                checkpoints.append({
                    "distance_miles": round(target, 2),
                    "longitude": longitude,
                    "latitude": latitude
                })
                break

            travelled += segment_distance

    return checkpoints, total_distance


def get_weather_forecast(latitude, longitude, arrival_time):
    """
    Fetch hourly weather at a checkpoint.

    Returns weather from the checkpoint's estimated arrival hour
    through the following 48 hours.
    """

    if arrival_time.tzinfo is None:
        arrival_time = arrival_time.replace(tzinfo=timezone.utc)

    arrival_time = arrival_time.astimezone(timezone.utc)

    params = {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": "wind_speed_10m,precipitation,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "snowfall_unit": "cm",
        "timezone": "UTC",
        "forecast_days": 7
    }

    data = None
    last_error = None

    for attempt in range(3):
        try:
            response = requests.get(
                WEATHER_URL,
                params=params,
                timeout=30
            )

            if response.status_code == 429 or response.status_code >= 500:
                last_error = (
                    f"Open-Meteo returned HTTP {response.status_code}: "
                    f"{response.text[:300]}"
                )

                if attempt < 2:
                    time.sleep(2 ** attempt)
                    continue

                raise ValueError(last_error)

            response.raise_for_status()
            data = response.json()
            break

        except requests.exceptions.Timeout as error:
            last_error = f"Weather API timed out: {error}"

            if attempt < 2:
                time.sleep(2 ** attempt)
                continue

            raise ValueError(last_error)

        except requests.exceptions.ConnectionError as error:
            last_error = f"Weather API connection failed: {error}"

            if attempt < 2:
                time.sleep(2 ** attempt)
                continue

            raise ValueError(last_error)

        except requests.exceptions.HTTPError as error:
            raise ValueError(
                f"Weather API request failed: {error}"
            )

        except requests.exceptions.RequestException as error:
            raise ValueError(
                f"Weather API request failed: {error}"
            )

    if data is None:
        raise ValueError(
            last_error or "Weather API did not return a response."
        )

    hourly = data.get("hourly", {})
    times = hourly.get("time", [])
    wind_values = hourly.get("wind_speed_10m", [])
    rain_values = hourly.get("precipitation", [])
    snow_values = hourly.get("snowfall", [])

    if not times:
        raise ValueError("No hourly weather forecast available.")

    target_hour = arrival_time.strftime("%Y-%m-%dT%H:00")

    start_index = None

    for index, forecast_time in enumerate(times):
        if forecast_time[:16] == target_hour:
            start_index = index
            break

    if start_index is None:
        raise ValueError(
            f"No forecast available for {target_hour} UTC. "
            "Choose a departure time within the available forecast period."
        )

    forecasts = []

    available_hours = min(
        FORECAST_HOURS + 1,
        len(times) - start_index,
        len(wind_values) - start_index,
        len(rain_values) - start_index,
        len(snow_values) - start_index
    )

    if available_hours <= 0:
        raise ValueError("No hourly forecast data is available.")

    for offset in range(available_hours):
        index = start_index + offset

        wind = wind_values[index]
        rain = rain_values[index]
        snow_cm = snow_values[index]

        if wind is None or rain is None or snow_cm is None:
            continue

        wind = float(wind)
        rain = float(rain)
        snow_inches = float(snow_cm) / 2.54

        if not all(
            math.isfinite(value)
            for value in [wind, rain, snow_inches]
        ):
            continue

        forecasts.append({
            "offset_hours": offset,
            "forecast_time": times[index] + " UTC",
            "weather": {
                "wind_mph": wind,
                "rain_in_hr": rain,
                "snow_in_hr": snow_inches,
                "forecast_time": times[index] + " UTC"
            }
        })

    if not forecasts:
        raise ValueError("No valid hourly weather values were returned.")

    return forecasts


def analyze_route_weather(
    route,
    departure_time,
    load_weight_lb,
    interval_miles=25
):
    """Calculate checkpoint risks and hourly forecasts for a route."""

    if isinstance(departure_time, str):
        departure_time = datetime.fromisoformat(
            departure_time.replace("Z", "+00:00")
        )

    if departure_time.tzinfo is None:
        departure_time = departure_time.replace(tzinfo=timezone.utc)

    departure_time = departure_time.astimezone(timezone.utc)

    if load_weight_lb < 0:
        raise ValueError("Load weight cannot be negative.")

    checkpoints, geometry_distance = get_checkpoint_coordinates(
        route["coordinates"],
        interval_miles
    )

    duration_seconds = route["duration_seconds"]
    results = []

    for checkpoint in checkpoints:
        distance_fraction = (
            checkpoint["distance_miles"] / geometry_distance
            if geometry_distance else 0
        )

        arrival_time = departure_time + timedelta(
            seconds=duration_seconds * distance_fraction
        )

        hourly_forecasts = get_weather_forecast(
            checkpoint["latitude"],
            checkpoint["longitude"],
            arrival_time
        )

        # Calculate risk for every forecast hour.
        for forecast in hourly_forecasts:
            weather = forecast["weather"]

            forecast["risk"] = calculate_checkpoint_risk(
                wind_mph=weather["wind_mph"],
                rain_in_hr=weather["rain_in_hr"],
                snow_in_hr=weather["snow_in_hr"],
                load_weight_lb=load_weight_lb
            )

        # Keep the original fields so existing route summaries
        # and frontend code continue to work.
        current_forecast = hourly_forecasts[0]

        results.append({
            **checkpoint,
            "estimated_arrival": arrival_time.isoformat(),
            "weather": current_forecast["weather"],
            "risk": current_forecast["risk"],
            "forecast": hourly_forecasts
        })

    return results
