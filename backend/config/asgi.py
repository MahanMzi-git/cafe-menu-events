import os

from django.core.asgi import get_asgi_application

if not os.environ.get("DJANGO_SETTINGS_MODULE"):
    raise RuntimeError(
        "DJANGO_SETTINGS_MODULE must be explicitly set for the ASGI deployment entry point"
    )

application = get_asgi_application()
