
from datetime import datetime
import math

from rest_framework.decorators import api_view
from rest_framework.response import Response

from .risk import calculate_checkpoint_risk
from .services import generate_routes
from .weather import analyze_route_weather


@api_view(["POST"])
def calculate_risk(request):
    try:
        wind = float(request.data.get("wind_mph", 0))
        rain = float(request.data.get("rain_in_hr", 0))
        snow = float(request.data.get("snow_in_hr", 0))
        load = float(request.data.get("load_weight_lb", 0))

        result = calculate_checkpoint_risk(
            wind_mph=wind,
            rain_in_hr=rain,
            snow_in_hr=snow,
            load_weight_lb=load
        )

        return Response(result)

    except (ValueError, TypeError) as error:
        return Response({"error": str(error)}, status=400)


def summarize_route(route, checkpoints):
    """Calculate route risk totals and average risk."""

    severe_miles = 0
    high_miles = 0
    no_travel_miles = 0
    total_weighted_risk = 0
    previous_distance = 0

    for checkpoint in checkpoints:
        distance = checkpoint["distance_miles"]

        segment_miles = max(0, distance - previous_distance)

        risk = checkpoint["risk"]
        level = risk["overall_risk"]

        if level == "Severe":
            severe_miles += segment_miles

        elif level == "No Travel":
            no_travel_miles += segment_miles

        elif level == "High":
            high_miles += segment_miles

        total_weighted_risk += risk["risk_score"] * segment_miles

        previous_distance = distance

    route_distance = route["distance_miles"]

    average_risk = (
        total_weighted_risk / route_distance
        if route_distance else 0
    )

    return {
        "severe_miles": round(severe_miles, 2),
        "high_miles": round(high_miles, 2),
        "no_travel_miles": round(no_travel_miles, 2),
        "average_risk_score": round(average_risk, 2),
        "has_no_travel": no_travel_miles > 0
    }

@api_view(["POST"])
def get_routes(request):

    try:
        origin = {
            "latitude": float(request.data["origin_latitude"]),
            "longitude": float(request.data["origin_longitude"])
        }

        destination = {
            "latitude": float(request.data["destination_latitude"]),
            "longitude": float(request.data["destination_longitude"])
        }

        load_weight = float(request.data["load_weight_lb"])

        interval = int(
            request.data.get("interval_miles", 25)
        )

        departure_value = request.data["departure_time"]

        departure_time = datetime.fromisoformat(
            departure_value.replace("Z", "+00:00")
        )

        # Validate coordinates
        for point in [origin, destination]:

            if not all(
                math.isfinite(value)
                for value in point.values()
            ):
                raise ValueError("Coordinates must be finite numbers.")

            if not -90 <= point["latitude"] <= 90:
                raise ValueError("Invalid latitude.")

            if not -180 <= point["longitude"] <= 180:
                raise ValueError("Invalid longitude.")

        # Validate load
        if not math.isfinite(load_weight) or load_weight < 0:
            raise ValueError(
                "Load weight must be a valid non-negative number."
            )

        # Validate checkpoint interval
        if interval not in [10, 25, 50]:
            raise ValueError(
                "Checkpoint interval must be 10, 25, or 50 miles."
            )

        # Generate routes
        routes = generate_routes(origin, destination)

        if not routes:
            raise ValueError("No routes available.")

        # Analyze weather for every route
        for route in routes:

            checkpoints = analyze_route_weather(
                route=route,
                departure_time=departure_time,
                load_weight_lb=load_weight,
                interval_miles=interval
            )

            route["checkpoints"] = checkpoints

            route["risk_summary"] = summarize_route(
                route,
                checkpoints
            )

        # Rank routes: routes with no No Travel sections first
        routes.sort(
            key=lambda route: (
                route["risk_summary"]["no_travel_miles"] > 0,
                route["risk_summary"]["no_travel_miles"],
                route["risk_summary"]["severe_miles"],
                route["risk_summary"]["high_miles"],
                route["risk_summary"]["average_risk_score"],
                route["duration_seconds"]
            )
        )

        # Assign rankings and recommendation status
        for rank, route in enumerate(routes, start=1):

            no_travel = (
                route["risk_summary"]["no_travel_miles"] > 0
            )

            route["rank"] = rank

            route["recommended"] = (
                rank == 1 and not no_travel
            )

            route["recommendation_status"] = (
                "Recommended"
                if route["recommended"]
                else (
                    "No Travel"
                    if no_travel
                    else "Alternative"
                )
            )

        # Final API response
        return Response({
            "success": True,
            "route_count": len(routes),
            "recommended_route": (
                routes[0]["route_id"]
                if routes[0]["recommended"]
                else None
            ),
            "routes": routes
        })

    except KeyError as error:
        return Response({
            "error": f"Missing required field: {error}"
        }, status=400)

    except (ValueError, TypeError) as error:
        return Response({
            "error": str(error)
        }, status=400)

    except Exception as error:
        return Response({
            "error": f"Route analysis failed: {str(error)}"
        }, status=502)
