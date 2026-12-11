Weather-Aware Truck Routing System

A full-stack web application that helps truck drivers identify safer routes by analyzing weather conditions, truck load weight, estimated travel time, and route risk levels.

The system generates multiple route options, evaluates weather conditions at checkpoints along each route, and recommends a safer route based on calculated risk.

Features

Multiple Route Options: Generates alternative routes between the selected origin and destination.
Weather-Based Risk Analysis: Evaluates wind speed, rainfall, and snowfall at route checkpoints.
Truck Load Rules: Considers truck load weight when calculating weather-related risks.
Weather Checkpoints: Supports checkpoint intervals of 10, 25, and 50 miles.
Risk Classification: Identifies Low, Moderate, High, Severe, and No Travel risk levels.
Route Recommendation: Recommends a route by considering risk levels and estimated travel duration.
Interactive Map: Displays route paths, weather checkpoints, and risk indicators.
48-Hour Forecast: Includes a forecast slider to explore weather conditions over the next 48 hours.
Risk Summary: Displays route distance, estimated travel time, and risk statistics.

Technology Stack

Frontend
React.js
JavaScript
HTML
CSS
Vite
Leaflet
React-Leaflet
Lucide React

Backend
Python
Django
Django REST Framework

External APIs
HeiGIT OpenRouteService – Route generation
Open-Meteo – Weather forecast data

 Project Structure


weather-truck-routing/
│
├── backend/
│   ├── config/
│   ├── routing/
│   ├── manage.py
│   └── requirements.txt
│
├── frontend-react/
│   ├── src/
│   ├── index.html
│   └── package.json
│
├── .gitignore
└── README.md


How It Works

1. Enter the origin and destination coordinates.
2. Select the departure date and time.
3. Enter the truck load weight.
4. Select a weather checkpoint interval.
5. Click Generate Safe Routes.
6. The backend requests route options and retrieves weather forecast data.
7. Weather conditions are evaluated at checkpoints using estimated arrival times.
8. Risk levels are calculated using weather conditions and truck load weight.
9. Routes are displayed on the interactive map with risk summaries.
10. The system recommends a safer route based on the calculated risk and travel time.

Risk Levels

Risk Level
Meaning
Recommendation
Low 
Safe weather conditions 
Safe to travel 
Moderate 
Slightly unfavorable weather 
Travel with caution
High 
Risky weather conditions 
Extra precautions required
Severe 
Dangerous weather conditions 
Avoid travel if possible
No Travel 
Extremely unsafe conditions 
Do not travel


