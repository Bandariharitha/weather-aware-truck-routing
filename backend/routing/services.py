
import os
import math
import requests


ORS_URL = (
    "https://api.heigit.org/openrouteservice/"
    "v2/directions/driving-hgv/geojson"
)

MAX_APPROX_DISTANCE_KM = 6000
TARGET_ROUTE_COUNT = 3


def calculate_distance_km(origin, destination):
    """Calculate approximate straight-line distance."""

    lat1 = math.radians(float(origin["latitude"]))
    lon1 = math.radians(float(origin["longitude"]))

    lat2 = math.radians(float(destination["latitude"]))
    lon2 = math.radians(float(destination["longitude"]))

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1)
        * math.cos(lat2)
        * math.sin(dlon / 2) ** 2
    )

    return 6371 * 2 * math.asin(math.sqrt(a))


def _extract_routes(data, strategy):
    routes = []

    for feature in data.get("features", []):
        properties = feature.get("properties", {})
        summary = properties.get("summary", {})
        geometry = feature.get("geometry", {})

        distance = summary.get("distance")
        duration = summary.get("duration")
        coordinates = geometry.get("coordinates", [])

        if distance is None or duration is None or not coordinates:
            continue

        routes.append({
            "name": "",
            "distance_meters": distance,
            "distance_miles": round(distance / 1609.344, 2),
            "duration_seconds": duration,
            "duration_minutes": round(duration / 60),
            "coordinates": coordinates,
            "routing_preference": strategy,
        })

    return routes


def _get_api_error(response):
    try:
        data = response.json()
        error = data.get("error", {})

        if isinstance(error, dict):
            message = error.get("message", str(data))
            code = error.get("code")

            if code is not None:
                return f"Error code {code}: {message}"

            return message

        return str(data)

    except (ValueError, AttributeError):
        return response.text[:1000]


def _get_route(headers, payload):
    response = requests.post(
        ORS_URL,
        json=payload,
        headers=headers,
        timeout=60,
    )

    if not response.ok:
        raise ValueError(
            f"HTTP {response.status_code}: {_get_api_error(response)}"
        )

    return response.json()


def _route_signature(route):
    """Identify duplicate route geometries."""

    return tuple(
        (
            round(point[0], 4),
            round(point[1], 4),
        )
        for point in route["coordinates"]
    )


def _add_unique_routes(existing_routes, new_routes):
    seen = {
        _route_signature(route)
        for route in existing_routes
    }

    for route in new_routes:
        signature = _route_signature(route)

        if signature not in seen:
            seen.add(signature)
            existing_routes.append(route)

    return existing_routes


def generate_routes(origin, destination):
    """Generate up to three unique full-length HGV routes."""

    api_key = os.getenv("OPENROUTESERVICE_API_KEY")

    if not api_key:
        raise ValueError(
            "OpenRouteService API key is missing. "
            "Check your backend .env file."
        )

    try:
        latitude1 = float(origin["latitude"])
        longitude1 = float(origin["longitude"])
        latitude2 = float(destination["latitude"])
        longitude2 = float(destination["longitude"])

    except (KeyError, TypeError, ValueError):
        raise ValueError("Invalid origin or destination coordinates.")

    values = [
        latitude1,
        longitude1,
        latitude2,
        longitude2,
    ]

    if not all(math.isfinite(value) for value in values):
        raise ValueError("Coordinates must be finite numbers.")

    if not (-90 <= latitude1 <= 90 and -90 <= latitude2 <= 90):
        raise ValueError("Latitude must be between -90 and 90.")

    if not (-180 <= longitude1 <= 180 and -180 <= longitude2 <= 180):
        raise ValueError("Longitude must be between -180 and 180.")

    distance_km = calculate_distance_km(origin, destination)

    if distance_km > MAX_APPROX_DISTANCE_KM:
        raise ValueError(
            f"Journey is approximately {distance_km:.2f} km. "
            "Maximum supported distance is 6000 km."
        )

    coordinates = [
        [longitude1, latitude1],
        [longitude2, latitude2],
    ]

    headers = {
        "Authorization": api_key,
        "Content-Type": "application/json",
        "Accept": "application/geo+json",
    }

    # Each strategy requests a complete route from origin to destination.
    # No alternative_routes parameter is used.
    strategies = [
        {
            "name": "recommended",
            "preference": "recommended",
            "avoid_features": None,
        },
        {
            "name": "avoid_tollways",
            "preference": "recommended",
            "avoid_features": ["tollways"],
        },
        {
            "name": "avoid_highways",
            "preference": "recommended",
            "avoid_features": ["highways"],
        },
        {
            "name": "shortest",
            "preference": "shortest",
            "avoid_features": None,
        },
        {
            "name": "fastest",
            "preference": "fastest",
            "avoid_features": None,
        },
    ]

    routes = []
    errors = []

    for strategy in strategies:

        payload = {
            "coordinates": coordinates,
            "instructions": False,
            "preference": strategy["preference"],
        }

        if strategy["avoid_features"]:
            payload["options"] = {
                "avoid_features": strategy["avoid_features"]
            }

        try:
            data = _get_route(headers, payload)

            new_routes = _extract_routes(
                data,
                strategy["name"],
            )

            print(
                f'{strategy["name"]} returned:',
                len(new_routes),
                "routes"
            )

            routes = _add_unique_routes(routes, new_routes)

            if len(routes) >= TARGET_ROUTE_COUNT:
                break

        except (
            ValueError,
            requests.exceptions.RequestException,
        ) as error:

            errors.append(f'{strategy["name"]}: {error}')

            print(
                f'{strategy["name"]} request failed:',
                error
            )

    if not routes:
        raise ValueError(
            "HeiGIT could not generate any truck routes. "
            + " | ".join(errors)
        )

    # Never create fake or duplicate routes.
    routes = routes[:TARGET_ROUTE_COUNT]

    for index, route in enumerate(routes, start=1):
        route["route_id"] = index
        route["name"] = f"Route {index}"

    print("FINAL UNIQUE HGV ROUTE COUNT:", len(routes))

    return routes
