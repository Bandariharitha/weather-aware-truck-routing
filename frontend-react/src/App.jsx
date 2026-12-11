
import React, { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./App.css";

import {
  MapContainer,
  TileLayer,
  Polyline,
  CircleMarker,
  Popup,
  useMap,
} from "react-leaflet";

import {
  Truck,
  MapPin,
  Navigation,
  CloudRain,
  Wind,
  Snowflake,
  Clock,
  Route,
  AlertTriangle,
  RefreshCw,
  Gauge,
  Thermometer,
} from "lucide-react";



const API_URL = "https://weather-aware-truck-routing-5vex.onrender.com/api/routes/";

const ROUTE_COLORS = ["#2563eb", "#f8c964", "#0891b2"];

const RISK_COLORS = {
  Low: "#16a34a",
  Moderate: "#ca8a04",
  High: "#ea580c",
  Severe: "#dc2626",
  "No Travel": "#7f1d1d",
};

const RISK_INTENSITY = {
  Low: 0.35,
  Moderate: 0.5,
  High: 0.68,
  Severe: 0.84,
  "No Travel": 1,
};

function getRiskColor(level) {
  return RISK_COLORS[level] || "#64748b";
}

function formatDuration(seconds) {
  if (!Number.isFinite(Number(seconds))) return "N/A";

  const totalMinutes = Math.round(Number(seconds) / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  return hours ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatForecastHour(hour) {
  if (hour === 0) return "Checkpoint arrival";

  return `${hour} hour${hour === 1 ? "" : "s"} after arrival`;
}

function MapBounds({ routes }) {
  const map = useMap();

  const points = useMemo(
    () =>
      routes.flatMap((route) =>
        (route.coordinates || []).map(([lon, lat]) => [lat, lon])
      ),
    [routes]
  );

  useEffect(() => {
    if (points.length > 0) {
      map.fitBounds(points, {
        padding: [45, 45],
        maxZoom: 10,
      });
    }
  }, [map, points]);

  return null;
}

/* Canvas-based Leaflet weather heatmap layer.
   This avoids Leaflet.heat plugin instance conflicts in Vite. */
function WeatherHeatLayer({ points }) {
  const map = useMap();

  useEffect(() => {
    if (!map || !Array.isArray(points) || points.length === 0) {
      return undefined;
    }

    const validPoints = points.filter(
      (point) =>
        Array.isArray(point) &&
        point.length >= 3 &&
        Number.isFinite(Number(point[0])) &&
        Number.isFinite(Number(point[1])) &&
        Number.isFinite(Number(point[2]))
    );

    if (validPoints.length === 0) return undefined;

    // Keep the heat layer above route lines but below checkpoint markers.
    let pane = map.getPane("weatherHeatPane");
    if (!pane) {
      pane = map.createPane("weatherHeatPane");
      pane.style.zIndex = "350";
      pane.style.pointerEvents = "none";
    }

    const canvas = L.DomUtil.create("canvas", "weather-heatmap-canvas", pane);
    canvas.style.position = "absolute";
    canvas.style.pointerEvents = "none";

    const ctx = canvas.getContext("2d");
    const radius = 68;
    let topLeft = null;

    const colorForIntensity = (value) => {
      if (value >= 0.9) return [153, 27, 27];       // No Travel
      if (value >= 0.78) return [239, 68, 68];      // Severe
      if (value >= 0.62) return [249, 115, 22];     // High
      if (value >= 0.45) return [234, 179, 8];      // Moderate
      return [34, 197, 94];                         // Low
    };

    const draw = () => {
      const size = map.getSize();
      const origin = map.containerPointToLayerPoint([0, 0]);
      topLeft = origin;

      canvas.width = Math.max(1, Math.round(size.x));
      canvas.height = Math.max(1, Math.round(size.y));
      canvas.style.width = `${size.x}px`;
      canvas.style.height = `${size.y}px`;
      L.DomUtil.setPosition(canvas, origin);

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.globalCompositeOperation = "source-over";

      validPoints.forEach(([latitude, longitude, rawIntensity]) => {
        const intensity = Math.max(0.1, Math.min(1, Number(rawIntensity)));
        const point = map
          .latLngToLayerPoint([Number(latitude), Number(longitude)])
          .subtract(topLeft);

        const [red, green, blue] = colorForIntensity(intensity);
        const gradient = ctx.createRadialGradient(
          point.x, point.y, 2,
          point.x, point.y, radius
        );

        const opacity = 0.28 + intensity * 0.32;
        gradient.addColorStop(0, `rgba(${red}, ${green}, ${blue}, ${opacity})`);
        gradient.addColorStop(0.38, `rgba(${red}, ${green}, ${blue}, ${opacity * 0.58})`);
        gradient.addColorStop(1, `rgba(${red}, ${green}, ${blue}, 0)`);

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    // Redraw after map movement, zooming, or resizing.
    map.on("moveend zoomend resize", draw);
    draw();

    return () => {
      map.off("moveend zoomend resize", draw);
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
    };
  }, [map, points]);

  return null;
}

function RiskBadge({ level }) {
  const color = getRiskColor(level);

  return (
    <span
      className="risk-badge"
      style={{
        backgroundColor: `${color}18`,
        color,
        borderColor: `${color}55`,
      }}
    >
      {level || "Unknown"}
    </span>
  );
}

function Stat({ icon: Icon, label, value }) {
  return (
    <div className="stat-item">
      <span className="stat-icon">
        <Icon size={17} />
      </span>

      <div>
        <span className="stat-label">{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function getRouteRisk(route) {
  const levels = ["No Travel", "Severe", "High", "Moderate", "Low"];
  const checkpoints = route.checkpoints || [];

  for (const level of levels) {
    if (
      checkpoints.some(
        (point) => point.risk?.overall_risk === level
      )
    ) {
      return level;
    }
  }

  return "Unknown";
}

function getForecastForCheckpoint(checkpoint, hour) {
  if (!checkpoint?.forecast?.length) {
    return {
      weather: checkpoint?.weather || {},
      risk: checkpoint?.risk || {},
    };
  }

  return (
    checkpoint.forecast.find(
      (item) => item.offset_hours === hour
    ) || checkpoint.forecast[0]
  );
}

function App() {
  const [form, setForm] = useState({
    origin_latitude: "",
    origin_longitude: "",
    destination_latitude: "",
    destination_longitude: "",
    departure_time: "",
    load_weight_lb: "20000",
    interval_miles: "25",
  });

  const [routes, setRoutes] = useState([]);
  const [recommendedRoute, setRecommendedRoute] = useState(null);
  const [selectedRoute, setSelectedRoute] = useState(null);

  const [forecastHour, setForecastHour] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [hasSearched, setHasSearched] = useState(false);

  const updateForm = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const submitForm = async (event) => {
    event.preventDefault();

    setError("");
    setLoading(true);
    setHasSearched(false);

    setRoutes([]);
    setSelectedRoute(null);
    setRecommendedRoute(null);
    setForecastHour(0);

    try {
      const departureDate = new Date(form.departure_time);

      if (Number.isNaN(departureDate.getTime())) {
        throw new Error(
          "Please enter a valid departure date and time."
        );
      }

      const payload = {
        origin_latitude: Number(form.origin_latitude),
        origin_longitude: Number(form.origin_longitude),
        destination_latitude: Number(form.destination_latitude),
        destination_longitude: Number(form.destination_longitude),
        load_weight_lb: Number(form.load_weight_lb),
        interval_miles: Number(form.interval_miles),
        departure_time: departureDate.toISOString(),
      };

      const response = await fetch(API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error ||
          data.detail ||
          `Request failed (${response.status})`
        );
      }

      if (
        !data.success ||
        !Array.isArray(data.routes) ||
        data.routes.length === 0
      ) {
        throw new Error(data.error || "No routes were returned.");
      }

      setRoutes(data.routes);
      setRecommendedRoute(data.recommended_route ?? null);

      const recommended =
        data.routes.find((route) => route.recommended) ||
        data.routes.find(
          (route) => route.route_id === data.recommended_route
        ) ||
        data.routes[0];

      setSelectedRoute(recommended);
      setHasSearched(true);
    } catch (err) {
      setError(
        err.message ||
        "Could not connect to the server. Check that Django is running."
      );
    } finally {
      setLoading(false);
    }
  };

  const allCheckpoints = selectedRoute?.checkpoints || [];

  // Use the shortest available forecast length so every checkpoint
  // has data for the selected slider hour.
  const maxForecastHour = allCheckpoints.length
    ? Math.max(
        0,
        Math.min(
          48,
          ...allCheckpoints.map((checkpoint) =>
            Math.max(0, (checkpoint.forecast?.length || 1) - 1)
          )
        )
      )
    : 48;

  const displayedCheckpoints = useMemo(
    () =>
      allCheckpoints.map((checkpoint) => ({
        ...checkpoint,
        selectedForecast: getForecastForCheckpoint(
          checkpoint,
          forecastHour
        ),
      })),
    [allCheckpoints, forecastHour]
  );
  
  // Convert selected checkpoint forecasts into Leaflet heatmap points.
// Leaflet heatmap format: [latitude, longitude, intensity]
const heatmapPoints = useMemo(() => {
  return displayedCheckpoints
    .filter(
      (checkpoint) =>
        Number.isFinite(Number(checkpoint.latitude)) &&
        Number.isFinite(Number(checkpoint.longitude))
    )
    .map((checkpoint) => {
      const riskLevel =
        checkpoint.selectedForecast?.risk?.overall_risk || "Low";

      const intensity = RISK_INTENSITY[riskLevel] ?? 0.2;

      return [
        Number(checkpoint.latitude),
        Number(checkpoint.longitude),
        intensity,
      ];
    });
}, [displayedCheckpoints]);


  const riskCounts = displayedCheckpoints.reduce(
    (counts, checkpoint) => {
      const level =
        checkpoint.selectedForecast?.risk?.overall_risk ||
        "Unknown";

      counts[level] = (counts[level] || 0) + 1;
      return counts;
    },
    {}
  );

  const mapCenter = useMemo(() => {
    const firstRoute = routes[0];

    if (firstRoute?.coordinates?.length) {
      const [longitude, latitude] = firstRoute.coordinates[0];
      return [latitude, longitude];
    }

    return [20.5937, 78.9629];
  }, [routes]);

  useEffect(() => {
    if (forecastHour > maxForecastHour) {
      setForecastHour(maxForecastHour);
    }
  }, [forecastHour, maxForecastHour]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home">
          <span className="brand-icon">
            <Truck size={23} />
          </span>

          <span>
            Weather<span className="brand-accent">Route</span>
          </span>
        </a>

        <div className="topbar-right">
          <span className="live-dot" />
          Weather-aware truck routing
        </div>
      </header>

      <main className="main-content" id="home">
        <section className="hero">
          <div className="hero-tag">
            SMART LOGISTICS · WEATHER INTELLIGENCE
          </div>

          <h1>
            Plan safer routes.
            <br />
            <span>Deliver with confidence.</span>
          </h1>

          <p>
            Compare driving routes using weather forecasts,
            truck load conditions, and estimated arrival times
            at every checkpoint.
          </p>
        </section>

        <section className="planner-layout">
          {/* TRIP FORM */}
          <aside className="panel form-panel">
            <div className="panel-heading">
              <div className="heading-icon">
                <Navigation size={19} />
              </div>

              <div>
                <h2>Trip details</h2>
                <p>Enter your journey information</p>
              </div>
            </div>

            <form onSubmit={submitForm}>
              <div className="form-section-label">ORIGIN</div>

              <div className="coordinate-grid">
                <label>
                  Latitude
                  <input
                    type="number"
                    name="origin_latitude"
                    step="any"
                    min="-90"
                    max="90"
                    placeholder="e.g. 17.385"
                    value={form.origin_latitude}
                    onChange={updateForm}
                    required
                  />
                </label>

                <label>
                  Longitude
                  <input
                    type="number"
                    name="origin_longitude"
                    step="any"
                    min="-180"
                    max="180"
                    placeholder="e.g. 78.486"
                    value={form.origin_longitude}
                    onChange={updateForm}
                    required
                  />
                </label>
              </div>

              <div className="form-section-label destination-label">
                DESTINATION
              </div>

              <div className="coordinate-grid">
                <label>
                  Latitude
                  <input
                    type="number"
                    name="destination_latitude"
                    step="any"
                    min="-90"
                    max="90"
                    placeholder="e.g. 12.971"
                    value={form.destination_latitude}
                    onChange={updateForm}
                    required
                  />
                </label>

                <label>
                  Longitude
                  <input
                    type="number"
                    name="destination_longitude"
                    step="any"
                    min="-180"
                    max="180"
                    placeholder="e.g. 77.594"
                    value={form.destination_longitude}
                    onChange={updateForm}
                    required
                  />
                </label>
              </div>

              <div className="form-divider" />

              <label className="full-label">
                <span>
                  <Clock size={15} />
                  Departure date and time
                </span>

                <input
                  type="datetime-local"
                  name="departure_time"
                  value={form.departure_time}
                  onChange={updateForm}
                  required
                />
              </label>

              <label className="full-label">
                <span>
                  <Truck size={15} />
                  Truck load weight (lb)
                </span>

                <input
                  type="number"
                  name="load_weight_lb"
                  min="0"
                  step="any"
                  value={form.load_weight_lb}
                  onChange={updateForm}
                  required
                />
              </label>

              <label className="full-label">
                <span>
                  <Route size={15} />
                  Weather checkpoint interval
                </span>

                <select
                  name="interval_miles"
                  value={form.interval_miles}
                  onChange={updateForm}
                >
                  <option value="10">Every 10 miles</option>
                  <option value="25">Every 25 miles</option>
                  <option value="50">Every 50 miles</option>
                </select>
              </label>

              <button
                className="submit-button"
                type="submit"
                disabled={loading}
              >
                {loading ? (
                  <>
                    <RefreshCw className="spin" size={18} />
                    Calculating routes...
                  </>
                ) : (
                  <>
                    <Navigation size={18} />
                    Generate safe routes
                  </>
                )}
              </button>
            </form>

            {error && (
              <div className="error-message">
                <AlertTriangle size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="form-note">
              <AlertTriangle size={15} />
              Weather forecasts depend on data availability
              for your selected departure time.
            </div>
          </aside>

          {/* RESULTS */}
          <section className="results-area">
            <div className="map-heading">
              <div>
                <h2>Route map</h2>
                <p>
                  {routes.length
                    ? `${routes.length} route option${routes.length === 1 ? "" : "s"} returned`
                    : "Your route options will appear here"}
                </p>
              </div>

              <span className="map-status">
                <span className="live-dot" />
                Interactive map
              </span>
            </div>

            {/* MAP */}
            <div className="map-container">
              <MapContainer
                center={mapCenter}
                zoom={5}
                scrollWheelZoom={true}
                className="route-map"
              >
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                {/* All route lines */}
                {[...routes]
                  .sort((a, b) => {
                    const aSelected =
                      a.route_id === selectedRoute?.route_id;
                    const bSelected =
                      b.route_id === selectedRoute?.route_id;

                    return Number(aSelected) - Number(bSelected);
                  })
                  .map((route) => {
                    const index = routes.findIndex(
                      (item) => item.route_id === route.route_id
                    );

                    const positions = (
                      route.coordinates || []
                    ).map(([longitude, latitude]) => [
                      latitude,
                      longitude,
                    ]);

                    const isSelected =
                      selectedRoute?.route_id === route.route_id;

                    if (!positions.length) return null;

                    return (
                      <React.Fragment key={route.route_id || index}>
                        <Polyline
                          positions={positions}
                          pathOptions={{
                            color: "#ffffff",
                            weight: isSelected ? 11 : 9,
                            opacity: 0.95,
                          }}
                        />

                        <Polyline
                          positions={positions}
                          pathOptions={{
                            color:
                              ROUTE_COLORS[index % ROUTE_COLORS.length],
                            weight: isSelected ? 7 : 5,
                            opacity: isSelected ? 1 : 0.85,
                            dashArray: index === 1 ? "10, 10" : null,
                          }}
                        />
                      </React.Fragment>
                    );
                  })}

                {/* Weather heatmap for the selected route */}
{selectedRoute && (
  <WeatherHeatLayer points={heatmapPoints} />
)}

                {/* Selected route checkpoint markers */}
                {displayedCheckpoints.map((checkpoint, index) => {
                  const forecast = checkpoint.selectedForecast;
                  const riskLevel = forecast?.risk?.overall_risk;
                  const color = getRiskColor(riskLevel);

                  return (
                    <CircleMarker
                      key={`${checkpoint.distance_miles}-${index}`}
                      center={[
                        checkpoint.latitude,
                        checkpoint.longitude,
                      ]}
                      radius={7}
                      pathOptions={{
                        color: "#ffffff",
                        fillColor: color,
                        fillOpacity: 1,
                        weight: 2,
                      }}
                    >
                      <Popup>
                        <strong>Checkpoint {index + 1}</strong>
                        <br />
                        Distance: {checkpoint.distance_miles} miles
                        <br />
                        Risk: {riskLevel || "Unknown"}
                        <br />
                        Forecast: {formatForecastHour(forecastHour)}
                        <br />
                        Wind: {forecast?.weather?.wind_mph ?? "N/A"} mph
                        <br />
                        Rain: {forecast?.weather?.rain_in_hr ?? "N/A"} in/hr
                        <br />
                        Snow: {forecast?.weather?.snow_in_hr ?? "N/A"} in/hr
                      </Popup>
                    </CircleMarker>
                  );
                })}

                {routes.length > 0 && <MapBounds routes={routes} />}
              </MapContainer>

              <div className="map-legend">
                {routes.map((route, index) => (
                  <span key={route.route_id || index}>
                    <i
                      style={{
                        display: "inline-block",
                        width: "22px",
                        height: "4px",
                        background:
                          ROUTE_COLORS[index % ROUTE_COLORS.length],
                        marginRight: "5px",
                        borderRadius: "4px",
                      }}
                    />
                    {route.name || `Route ${index + 1}`}
                  </span>
                ))}

                {Object.entries(RISK_COLORS).map(([level, color]) => (
                  <span key={level}>
                    <i
                      className="legend-dot"
                      style={{ background: color }}
                    />
                    {level}
                  </span>
                ))}
              </div>
            </div>

            {/* FORECAST SLIDER */}
            {hasSearched && selectedRoute && (
              <section className="forecast-panel">
                <div className="forecast-heading">
                  <div>
                    <h3>
                      <Thermometer size={18} />
                      Weather forecast timeline
                    </h3>
                    <p>
                      View checkpoint weather conditions over the next
                      48 hours.
                    </p>
                  </div>

                  <strong className="forecast-hour-value">
                    {forecastHour}h
                  </strong>
                </div>

                <input
                  className="forecast-slider"
                  type="range"
                  min="0"
                  max={maxForecastHour}
                  step="1"
                  value={Math.min(forecastHour, maxForecastHour)}
                  onChange={(event) =>
                    setForecastHour(Number(event.target.value))
                  }
                  aria-label="Weather forecast hour"
                />

                <div className="forecast-slider-labels">
                  <span>0h · Arrival</span>
                  <span>{Math.floor(maxForecastHour / 2)}h</span>
                  <span>{maxForecastHour}h</span>
                </div>

                <div className="forecast-selected-time">
                  Showing: <strong>{formatForecastHour(forecastHour)}</strong>
                </div>
              </section>
            )}

            {/* ROUTE CARDS */}
            {hasSearched && (
              <>
                <div className="results-heading">
                  <div>
                    <h2>Available routes</h2>
                    <p>
                      Select a route to inspect its weather checkpoints.
                    </p>
                  </div>

                  <span className="route-count">
                    {routes.length} found
                  </span>
                </div>

                <div className="route-list">
                  {routes.map((route, index) => {
                    const isSelected =
                      selectedRoute?.route_id === route.route_id;

                    const isRecommended =
                      route.recommended ||
                      route.route_id === recommendedRoute;

                    return (
                      <button
                        type="button"
                        key={route.route_id || index}
                        className={`route-card ${
                          isSelected ? "selected" : ""
                        }`}
                        onClick={() => {
                          setSelectedRoute(route);
                          setForecastHour(0);
                        }}
                      >
                        <div className="route-card-top">
                          <div className="route-name">
                            <span
                              className="route-color"
                              style={{
                                background:
                                  ROUTE_COLORS[index % ROUTE_COLORS.length],
                              }}
                            />

                            <strong>
                              {route.name || `Route ${index + 1}`}
                            </strong>

                            {isRecommended && (
                              <span className="recommended-tag">
                                Recommended
                              </span>
                            )}
                          </div>

                          <span className="route-rank">
                            {isSelected ? "Selected" : "View details"}
                          </span>
                        </div>

                        <div className="route-stats">
                          <Stat
                            icon={Route}
                            label="Distance"
                            value={`${route.distance_miles ?? "N/A"} mi`}
                          />

                          <Stat
                            icon={Clock}
                            label="Duration"
                            value={formatDuration(route.duration_seconds)}
                          />

                          <Stat
                            icon={Gauge}
                            label="Checkpoints"
                            value={route.checkpoints?.length ?? 0}
                          />
                        </div>

                        <div className="route-risk-line">
  <span>Overall route risk</span>
  <RiskBadge level={getRouteRisk(route)} />
</div>

{/* Detailed route risk summary */}
<div className="route-risk-summary">
  <div className="route-risk-summary-item">
    <span>Severe miles</span>
    <strong>
      {Number(route.risk_summary?.severe_miles ?? 0).toFixed(1)} mi
    </strong>
  </div>

  <div className="route-risk-summary-item">
    <span>High-risk miles</span>
    <strong>
      {Number(route.risk_summary?.high_miles ?? 0).toFixed(1)} mi
    </strong>
  </div>

  <div className="route-risk-summary-item">
    <span>No Travel miles</span>
    <strong>
      {Number(route.risk_summary?.no_travel_miles ?? 0).toFixed(1)} mi
    </strong>
  </div>

  <div className="route-risk-summary-item">
    <span>Average risk score</span>
    <strong>
      {Number(
        route.risk_summary?.average_risk_score ?? 0
      ).toFixed(2)} / 5
    </strong>
  </div>
</div>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* CHECKPOINT DETAILS */}
            {hasSearched && selectedRoute && (
              <>
                <div className="results-heading checkpoint-heading">
                  <div>
                    <h2>Weather checkpoints</h2>
                    <p>
                      {selectedRoute.name} · {allCheckpoints.length} checkpoints
                    </p>
                  </div>
                </div>

                <div className="risk-summary">
                  {[
                    "Low",
                    "Moderate",
                    "High",
                    "Severe",
                    "No Travel",
                  ].map((level) => (
                    <div className="risk-summary-item" key={level}>
                      <span
                        className="risk-summary-dot"
                        style={{ background: getRiskColor(level) }}
                      />
                      <strong>{riskCounts[level] || 0}</strong>
                      <small>{level}</small>
                    </div>
                  ))}
                </div>

                <p className="checkpoint-forecast-note">
                  Checkpoint weather for:{" "}
                  <strong>{formatForecastHour(forecastHour)}</strong>
                </p>

                <div className="checkpoint-list">
                  {displayedCheckpoints.map((checkpoint, index) => {
                    const weather =
                      checkpoint.selectedForecast?.weather || {};
                    const risk =
                      checkpoint.selectedForecast?.risk || {};

                    return (
                      <article
                        className="checkpoint-card"
                        key={`${checkpoint.distance_miles}-${index}`}
                      >
                        <div className="checkpoint-top">
                          <div>
                            <span className="checkpoint-number">
                              CHECKPOINT {index + 1}
                            </span>

                            <h3>{checkpoint.distance_miles} miles</h3>
                          </div>

                          <RiskBadge level={risk.overall_risk} />
                        </div>

                        <div className="weather-grid">
                          <div className="weather-item">
                            <Wind size={18} />
                            <span>Wind</span>
                            <strong>
                              {weather.wind_mph ?? "N/A"} mph
                            </strong>
                            <small>
                              {risk.individual_risks?.wind || "—"}
                            </small>
                          </div>

                          <div className="weather-item">
                            <CloudRain size={18} />
                            <span>Rain</span>
                            <strong>
                              {weather.rain_in_hr ?? "N/A"} in/hr
                            </strong>
                            <small>
                              {risk.individual_risks?.rain || "—"}
                            </small>
                          </div>

                          <div className="weather-item">
                            <Snowflake size={18} />
                            <span>Snow</span>
                            <strong>
                              {weather.snow_in_hr ?? "N/A"} in/hr
                            </strong>
                            <small>
                              {risk.individual_risks?.snow || "—"}
                            </small>
                          </div>
                        </div>

                        <div className="checkpoint-footer">
                          <span>
                            <Clock size={14} />
                            Estimated arrival
                          </span>

                          <strong>
                            {checkpoint.estimated_arrival
                              ? new Date(
                                  checkpoint.estimated_arrival
                                ).toLocaleString()
                              : "N/A"}
                          </strong>
                        </div>

                        {risk.reasons?.length > 0 && (
                          <p className="risk-reason">
                            <AlertTriangle size={14} />
                            {risk.reasons.join(" ")}
                          </p>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {!hasSearched && !loading && (
              <div className="empty-state">
                <div className="empty-icon">
                  <MapPin size={30} />
                </div>

                <h3>Ready to plan your journey?</h3>

                <p>
                  Enter your origin, destination, departure time,
                  and truck load to calculate routes and weather risks.
                </p>
              </div>
            )}
          </section>
        </section>
      </main>

      <footer className="footer">
        WeatherRoute · Weather-aware truck routing
        <span>Plan smart. Drive safe.</span>
      </footer>
    </div>
  );
}

export default App;
