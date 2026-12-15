from django.contrib.auth.models import AbstractUser


class User(AbstractUser):
    """Custom user model for Sinadia staff authentication (owner decision D04).

    Initial PR04 authorization relies on Django's native ``is_staff`` and
    ``is_superuser`` flags while keeping ``AUTH_USER_MODEL`` extensible for
    future granular roles without rewriting identity migrations.
    """

    class Meta(AbstractUser.Meta):
        swappable = "AUTH_USER_MODEL"
