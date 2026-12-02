"""Safe local defaults for the foundation phase.

These defaults point at a dedicated PR01 database name and loopback port.
They do not create a database or connect to an existing service.
"""

from .base import *  # noqa: F403

DEBUG = True
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "local-only-pr01-not-for-production")  # noqa: F405
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost,testserver").split(",")  # noqa: F405

DATABASES["default"].update(  # noqa: F405
    NAME=os.environ.get("DJANGO_DB_NAME", "sinadia_pr01_dev"),  # noqa: F405
    USER=os.environ.get("DJANGO_DB_USER", "sinadia_pr01"),  # noqa: F405
    PASSWORD=os.environ.get("DJANGO_DB_PASSWORD", ""),  # noqa: F405
    HOST=os.environ.get("DJANGO_DB_HOST", "127.0.0.1"),  # noqa: F405
    PORT=env_port("DJANGO_DB_PORT", default=55432),  # noqa: F405
)
