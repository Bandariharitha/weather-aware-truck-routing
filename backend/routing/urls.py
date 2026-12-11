
from django.urls import path
from . import views


urlpatterns = [
    path(
        "calculate-risk/",
        views.calculate_risk,
        name="calculate-risk"
    ),
    path(
        "routes/",
        views.get_routes,
        name="get-routes"
    ),
]