"""Safe local defaults for the foundation phase.

These defaults point at a dedicated PR01 database name and loopback port.
They do not create a database or connect to an existing service.
"""

from .base import *  # noqa: F403

DEBUG = True
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "local-only-pr01-not-for-production")  # noqa: F405
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost,testserver").split(",")  # noqa: F405
