from datetime import date
import io
from pathlib import Path
import re
import struct
import tempfile
from types import SimpleNamespace
from unittest.mock import patch
import zlib

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image
from rest_framework.settings import api_settings
from rest_framework.test import APIClient

from apps.catalog.media_upload import MediaValidationError, validate_and_reencode_image
from apps.catalog.models import EventCategory, GalleryCollection, MenuCategory, MenuItem

User = get_user_model()
UUID_FILENAME_RE = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp)$")
SAFE_URL_RE = re.compile(r"^/media/uploads/\d{4}/\d{2}/[0-9a-f]{32}\.(jpg|png|webp)$")


def _make_jpeg_bytes(size=(64, 48), color=(180, 70, 50), *, with_exif=False, orientation=None) -> bytes:
    img = Image.new("RGB", size, color)
    buf = io.BytesIO()
    save_kwargs = {"format": "JPEG", "quality": 90}
    if with_exif:
        exif = Image.Exif()
        exif[271] = "SinadiaTestCamera"  # Make
        exif[272] = "SecretModel-9000"   # Model
        exif[270] = "Sensitive EXIF description"  # ImageDescription
        if orientation is not None:
            exif[274] = orientation
        save_kwargs["exif"] = exif.tobytes()
    img.save(buf, **save_kwargs)
    return buf.getvalue()


def _make_png_bytes(size=(48, 36), mode="RGBA", color=(40, 120, 90, 180), *, with_text=False) -> bytes:
    img = Image.new(mode, size, color)
    buf = io.BytesIO()
    if with_text:
        from PIL.PngImagePlugin import PngInfo

        meta = PngInfo()
        meta.add_text("Comment", "Sensitive PNG metadata comment")
        meta.add_text("Author", "PrivateStaffAuthor")
        img.save(buf, format="PNG", pnginfo=meta)
    else:
        img.save(buf, format="PNG")
    return buf.getvalue()


def _make_webp_bytes(size=(56, 40), mode="RGBA", color=(90, 60, 150, 210)) -> bytes:
    img = Image.new(mode, size, color)
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=85)
    return buf.getvalue()


def _make_animated_webp_bytes() -> bytes:
    frame1 = Image.new("RGB", (24, 24), (200, 10, 10))
    frame2 = Image.new("RGB", (24, 24), (10, 10, 200))
    buf = io.BytesIO()
    frame1.save(buf, format="WEBP", save_all=True, append_images=[frame2], duration=100, loop=0)
    return buf.getvalue()


def _make_minimal_png_with_header_dimensions(width: int, height: int) -> bytes:
    """Build a structurally valid tiny PNG header claiming huge width/height (bomb/oversized test)."""

    def chunk(chunk_type: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(chunk_type + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + chunk_type + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00" * 16)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")


class MediaUploadPipelineTests(TestCase):
    UPLOAD_URL = "/api/v1/manage/media/upload/"

    def setUp(self):
        cache.clear()
        self.temp_media_dir = tempfile.TemporaryDirectory(prefix="sinadia_pr05_media_")
        self.media_override = override_settings(MEDIA_ROOT=Path(self.temp_media_dir.name))
        self.media_override.enable()

        self.password = "Sinadia-Media-Pass-2026!"
        self.staff = User.objects.create_user(
            username="media_staff",
            password=self.password,
            is_staff=True,
            is_active=True,
        )
        self.superuser = User.objects.create_superuser(
            username="media_owner",
            email="owner@sinadia.example",
            password=self.password,
        )
        self.non_staff = User.objects.create_user(
            username="media_guest",
            password=self.password,
            is_staff=False,
            is_active=True,
        )
        self.inactive_staff = User.objects.create_user(
            username="media_inactive",
            password=self.password,
            is_staff=True,
            is_active=False,
        )

    def tearDown(self):
        self.media_override.disable()
        self.temp_media_dir.cleanup()
        cache.clear()

    def _stored_files(self) -> list[Path]:
        root = Path(self.temp_media_dir.name)
        return sorted(p for p in root.rglob("*") if p.is_file())

    def _staff_client(self, user=None) -> tuple[APIClient, str]:
        target = user or self.staff
        client = APIClient(enforce_csrf_checks=True)
        csrf_resp = client.get("/api/v1/auth/csrf/")
        token = csrf_resp.json()["csrfToken"]
        login_resp = client.post(
            "/api/v1/auth/login/",
            {"username": target.username, "password": self.password},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(login_resp.status_code, 200)
        return client, login_resp.json()["csrfToken"]

    def _upload(self, client: APIClient, uploaded_file, *, csrf: str | None = None, extra_headers=None):
        headers = dict(extra_headers or {})
        if csrf is not None:
            headers["HTTP_X_CSRFTOKEN"] = csrf
        data = {"file": uploaded_file} if uploaded_file is not None else {}
        return client.post(self.UPLOAD_URL, data, format="multipart", **headers)

    # ------------------------------------------------------------------
    # Authentication, Authorization, HTTP Methods & CSRF
    # ------------------------------------------------------------------

    def test_auth_matrix_and_csrf_enforcement(self):
        jpg_bytes = _make_jpeg_bytes()

        # Anonymous without CSRF -> 403
        anon_csrf = APIClient(enforce_csrf_checks=True)
        resp_anon_no_csrf = self._upload(
            anon_csrf, SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg")
        )
        self.assertEqual(resp_anon_no_csrf.status_code, 403)

        # Anonymous with valid CSRF -> 403 (staff auth required)
        anon_token = anon_csrf.get("/api/v1/auth/csrf/").json()["csrfToken"]
        resp_anon_with_csrf = self._upload(
            anon_csrf,
            SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg"),
            csrf=anon_token,
        )
        self.assertEqual(resp_anon_with_csrf.status_code, 403)

        # Authenticated non-staff -> 403
        non_staff_client = APIClient()
        non_staff_client.force_login(self.non_staff)
        resp_non_staff = self._upload(
            non_staff_client, SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg")
        )
        self.assertEqual(resp_non_staff.status_code, 403)

        # Inactive staff -> 403
        inactive_client = APIClient()
        inactive_client.force_login(self.inactive_staff)
        resp_inactive = self._upload(
            inactive_client, SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg")
        )
        self.assertEqual(resp_inactive.status_code, 403)

        # Authenticated staff missing CSRF -> 403
        staff_client, csrf_token = self._staff_client(self.staff)
        resp_missing_csrf = self._upload(
            staff_client, SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg")
        )
        self.assertEqual(resp_missing_csrf.status_code, 403)

        # Authenticated staff invalid CSRF -> 403
        resp_bad_csrf = self._upload(
            staff_client,
            SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg"),
            csrf="invalid-csrf-token-value",
        )
        self.assertEqual(resp_bad_csrf.status_code, 403)

        self.assertEqual(self._stored_files(), [])

        # Authenticated staff valid CSRF -> 201
        resp_ok = self._upload(
            staff_client,
            SimpleUploadedFile("coffee.jpg", jpg_bytes, content_type="image/jpeg"),
            csrf=csrf_token,
        )
        self.assertEqual(resp_ok.status_code, 201)
        self.assertIn("no-store", resp_ok["Cache-Control"])

        # Superuser valid CSRF -> 201
        super_client, super_csrf = self._staff_client(self.superuser)
        resp_super = self._upload(
            super_client,
            SimpleUploadedFile("owner.jpg", jpg_bytes, content_type="image/jpeg"),
            csrf=super_csrf,
        )
        self.assertEqual(resp_super.status_code, 201)

        # Disallowed HTTP methods rejected for staff
        for method in ("get", "put", "patch", "delete"):
            with self.subTest(method=method):
                resp = getattr(staff_client, method)(self.UPLOAD_URL, HTTP_X_CSRFTOKEN=csrf_token)
                self.assertEqual(resp.status_code, 405)

    # ------------------------------------------------------------------
    # Valid JPEG, PNG, WebP uploads + Re-encoding + Metadata Stripping
    # ------------------------------------------------------------------

    def test_valid_jpeg_upload_strips_exif_transposes_orientation_and_decodes_cleanly(self):
        client, csrf = self._staff_client()
        # 64x48 JPEG with EXIF Orientation=6 (90 deg CW -> transposed to 48x64) + sensitive EXIF tags
        raw_jpg = _make_jpeg_bytes(size=(64, 48), with_exif=True, orientation=6)
        self.assertIn(b"SinadiaTestCamera", raw_jpg)

        resp = self._upload(
            client,
            SimpleUploadedFile("Espresso Photo.JPEG", raw_jpg, content_type="image/jpeg"),
            csrf=csrf,
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        payload = resp.json()

        self.assertRegex(payload["url"], SAFE_URL_RE)
        self.assertRegex(payload["filename"], UUID_FILENAME_RE)
        self.assertTrue(payload["filename"].endswith(".jpg"))
        self.assertEqual(payload["format"], "jpeg")
        self.assertEqual(payload["content_type"], "image/jpeg")
        self.assertEqual((payload["width"], payload["height"]), (48, 64))
        self.assertGreater(payload["size_bytes"], 0)
        self.assertNotIn("Espresso", payload["url"])
        self.assertNotIn(self.temp_media_dir.name, resp.content.decode("utf-8"))

        stored_files = self._stored_files()
        self.assertEqual(len(stored_files), 1)
        stored_bytes = stored_files[0].read_bytes()
        self.assertEqual(len(stored_bytes), payload["size_bytes"])
        self.assertNotIn(b"SinadiaTestCamera", stored_bytes)
        self.assertNotIn(b"SecretModel-9000", stored_bytes)
        self.assertNotIn(b"Sensitive EXIF", stored_bytes)

        with Image.open(io.BytesIO(stored_bytes)) as decoded:
            self.assertEqual(decoded.format, "JPEG")
            self.assertEqual(decoded.size, (48, 64))
            self.assertEqual(len(decoded.getexif()), 0)
            decoded.load()

    def test_valid_png_upload_preserves_alpha_strips_text_metadata_and_decodes_cleanly(self):
        client, csrf = self._staff_client()
        raw_png = _make_png_bytes(size=(48, 36), mode="RGBA", with_text=True)
        self.assertIn(b"Sensitive PNG metadata comment", raw_png)

        resp = self._upload(
            client,
            SimpleUploadedFile("gallery-ring.png", raw_png, content_type="image/png"),
            csrf=csrf,
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        payload = resp.json()
        self.assertRegex(payload["url"], SAFE_URL_RE)
        self.assertTrue(payload["filename"].endswith(".png"))
        self.assertEqual(payload["format"], "png")
        self.assertEqual(payload["content_type"], "image/png")
        self.assertEqual((payload["width"], payload["height"]), (48, 36))

        stored_files = self._stored_files()
        self.assertEqual(len(stored_files), 1)
        stored_bytes = stored_files[0].read_bytes()
        self.assertNotIn(b"Sensitive PNG metadata comment", stored_bytes)
        self.assertNotIn(b"PrivateStaffAuthor", stored_bytes)

        with Image.open(io.BytesIO(stored_bytes)) as decoded:
            self.assertEqual(decoded.format, "PNG")
            self.assertEqual(decoded.mode, "RGBA")
            self.assertEqual(decoded.size, (48, 36))
            self.assertEqual(decoded.getpixel((0, 0))[3], 180)
            decoded.load()

    def test_valid_webp_upload_stores_uuid_file_and_decodes_cleanly(self):
        client, csrf = self._staff_client()
        raw_webp = _make_webp_bytes(size=(56, 40), mode="RGBA")

        resp = self._upload(
            client,
            SimpleUploadedFile("event-poster.webp", raw_webp, content_type="image/webp"),
            csrf=csrf,
        )
        self.assertEqual(resp.status_code, 201, resp.content)
        payload = resp.json()
        self.assertRegex(payload["url"], SAFE_URL_RE)
        self.assertTrue(payload["filename"].endswith(".webp"))
        self.assertEqual(payload["format"], "webp")
        self.assertEqual(payload["content_type"], "image/webp")
        self.assertEqual((payload["width"], payload["height"]), (56, 40))

        stored_files = self._stored_files()
        self.assertEqual(len(stored_files), 1)
        with Image.open(stored_files[0]) as decoded:
            self.assertEqual(decoded.format, "WEBP")
            self.assertEqual(decoded.size, (56, 40))
            decoded.load()

    def test_uploaded_media_url_integrates_with_catalog_models_and_public_api(self):
        client, csrf = self._staff_client()
        upload_resp = self._upload(
            client,
            SimpleUploadedFile("menu-item.webp", _make_webp_bytes(size=(80, 60)), content_type="image/webp"),
            csrf=csrf,
        )
        self.assertEqual(upload_resp.status_code, 201)
        media_url = upload_resp.json()["url"]

        menu_cat = MenuCategory.objects.create(legacy_id="coffee", name="قهوه", position=1)
        event_cat = EventCategory.objects.create(legacy_id="music", name="موسیقی", position=1)

        # Save to MenuItem, EventSeries, and GalleryCollection
        item_resp = client.post(
            "/api/v1/manage/menu-items/",
            {
                "category_id": menu_cat.pk,
                "name": "اسپرسو ویژه",
                "price_toman": 190000,
                "image": media_url,
                "is_available": True,
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(item_resp.status_code, 201)
        self.assertEqual(item_resp.json()["image"], media_url)

        event_resp = client.post(
            "/api/v1/manage/events/",
            {
                "status": "published",
                "category_id": event_cat.pk,
                "title": "عصر موسیقی",
                "start_on": date.today().isoformat(),
                "image": media_url,
                "alt": "پوستر رویداد",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(event_resp.status_code, 201)
        self.assertEqual(event_resp.json()["active_schedule"]["image"], media_url)

        col_resp = client.post(
            "/api/v1/manage/gallery-collections/",
            {
                "name": "گردنبند",
                "title": "گردنبند نقره",
                "audience": "women",
                "category_key": "necklace",
                "image": media_url,
                "image_width": 80,
                "image_height": 60,
                "status": "published",
            },
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(col_resp.status_code, 201)
        self.assertEqual(col_resp.json()["image"], media_url)

        # Verify public API contracts remain intact and return the exact URL
        pub_client = APIClient()
        pub_menu = pub_client.get("/api/v1/public/menu/").json()
        self.assertEqual(pub_menu["items"][0]["image"], media_url)
        self.assertEqual(pub_menu["items"][0]["price_toman"], 190000)

        pub_events = pub_client.get("/api/v1/public/events/", {"from": date.today().isoformat(), "days": 7}).json()
        self.assertEqual(pub_events["events"][0]["image"], media_url)

        pub_gallery = pub_client.get("/api/v1/public/gallery/").json()
        self.assertEqual(pub_gallery["collections"][0]["image"], media_url)
        self.assertEqual(pub_gallery["collections"][0]["width"], 80)
        self.assertEqual(pub_gallery["collections"][0]["height"], 60)

    # ------------------------------------------------------------------
    # Invalid, Spoofed, Malicious, Oversized, Bomb & Corrupt Uploads
    # ------------------------------------------------------------------

    def test_rejects_spoofed_extensions_and_spoofed_mime_types(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes()
        png_bytes = _make_png_bytes()
        webp_bytes = _make_webp_bytes()

        cases = [
            ("png_as_jpg", SimpleUploadedFile("spoof.jpg", png_bytes, content_type="image/jpeg")),
            ("jpg_as_png", SimpleUploadedFile("spoof.png", jpg_bytes, content_type="image/png")),
            ("webp_as_jpg", SimpleUploadedFile("spoof.jpg", webp_bytes, content_type="image/jpeg")),
            ("jpg_as_svg_ext", SimpleUploadedFile("spoof.svg", jpg_bytes, content_type="image/jpeg")),
            ("jpg_as_exe_ext", SimpleUploadedFile("spoof.exe", jpg_bytes, content_type="image/jpeg")),
            ("jpg_with_png_mime", SimpleUploadedFile("real.jpg", jpg_bytes, content_type="image/png")),
            ("png_with_html_mime", SimpleUploadedFile("real.png", png_bytes, content_type="text/html")),
            ("webp_with_svg_mime", SimpleUploadedFile("real.webp", webp_bytes, content_type="image/svg+xml")),
        ]
        for label, uploaded in cases:
            with self.subTest(case=label):
                resp = self._upload(client, uploaded, csrf=csrf)
                self.assertEqual(resp.status_code, 400, f"{label}: {resp.content}")
        self.assertEqual(self._stored_files(), [])

    def test_rejects_svg_html_executables_and_polyglots(self):
        client, csrf = self._staff_client()
        svg_payload = b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
        html_payload = b"<!DOCTYPE html><html><body><script>alert(1)</script></body></html>"
        pe_payload = b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff\x00\x00" + b"\x00" * 64
        elf_payload = b"\x7fELF\x02\x01\x01\x00" + b"\x00" * 64
        script_payload = b"#!/bin/sh\nrm -rf /\n"

        jpg_polyglot_raw = _make_jpeg_bytes() + b"<?php system($_GET['cmd']); ?>"
        jpg_polyglot_fake_eoi = _make_jpeg_bytes() + b"<script>alert(1)</script>\xff\xd9"
        png_polyglot = _make_png_bytes() + b"<script>alert(1)</script>"
        webp_polyglot = _make_webp_bytes() + b"<script>alert(1)</script>"

        cases = [
            ("svg_direct", SimpleUploadedFile("icon.svg", svg_payload, content_type="image/svg+xml")),
            ("svg_disguised_jpg", SimpleUploadedFile("icon.jpg", svg_payload, content_type="image/jpeg")),
            ("html_direct", SimpleUploadedFile("page.html", html_payload, content_type="text/html")),
            ("html_disguised_png", SimpleUploadedFile("page.png", html_payload, content_type="image/png")),
            ("pe_disguised_jpg", SimpleUploadedFile("evil.jpg", pe_payload, content_type="image/jpeg")),
            ("elf_disguised_webp", SimpleUploadedFile("evil.webp", elf_payload, content_type="image/webp")),
            ("shell_disguised_png", SimpleUploadedFile("evil.png", script_payload, content_type="image/png")),
            ("jpeg_polyglot_trailing", SimpleUploadedFile("poly.jpg", jpg_polyglot_raw, content_type="image/jpeg")),
            ("jpeg_polyglot_fake_eoi", SimpleUploadedFile("poly2.jpg", jpg_polyglot_fake_eoi, content_type="image/jpeg")),
            ("png_polyglot_trailing", SimpleUploadedFile("poly.png", png_polyglot, content_type="image/png")),
            ("webp_polyglot_trailing", SimpleUploadedFile("poly.webp", webp_polyglot, content_type="image/webp")),
            ("animated_webp", SimpleUploadedFile("anim.webp", _make_animated_webp_bytes(), content_type="image/webp")),
        ]
        for label, uploaded in cases:
            with self.subTest(case=label):
                resp = self._upload(client, uploaded, csrf=csrf)
                self.assertEqual(resp.status_code, 400, f"{label}: {resp.content}")
        self.assertEqual(self._stored_files(), [])

    def test_rejects_corrupt_truncated_empty_and_missing_files(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes(size=(120, 120))
        png_bytes = _make_png_bytes(size=(120, 120))
        webp_bytes = _make_webp_bytes(size=(120, 120))

        cases = [
            ("corrupt_jpg", SimpleUploadedFile("bad.jpg", b"\xff\xd8\xff\xe0" + b"\x00\x10JFIF" + b"garbage" * 20, content_type="image/jpeg")),
            ("corrupt_png", SimpleUploadedFile("bad.png", b"\x89PNG\r\n\x1a\n" + b"not-a-valid-png", content_type="image/png")),
            ("corrupt_webp", SimpleUploadedFile("bad.webp", b"RIFF\x14\x00\x00\x00WEBPcorruptdata!", content_type="image/webp")),
            ("truncated_jpg", SimpleUploadedFile("trunc.jpg", jpg_bytes[: len(jpg_bytes) // 2], content_type="image/jpeg")),
            ("truncated_png", SimpleUploadedFile("trunc.png", png_bytes[: len(png_bytes) // 2], content_type="image/png")),
            ("truncated_webp", SimpleUploadedFile("trunc.webp", webp_bytes[: len(webp_bytes) // 2], content_type="image/webp")),
            ("empty_file", SimpleUploadedFile("empty.jpg", b"", content_type="image/jpeg")),
        ]
        for label, uploaded in cases:
            with self.subTest(case=label):
                resp = self._upload(client, uploaded, csrf=csrf)
                self.assertEqual(resp.status_code, 400, f"{label}: {resp.content}")

        # Missing file field
        missing_resp = client.post(self.UPLOAD_URL, {}, format="multipart", HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(missing_resp.status_code, 400)

        # Wrong field name ("image" instead of "file")
        wrong_field_resp = client.post(
            self.UPLOAD_URL,
            {"image": SimpleUploadedFile("ok.jpg", jpg_bytes, content_type="image/jpeg")},
            format="multipart",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(wrong_field_resp.status_code, 400)

        # Multiple files in one request
        multi_resp = client.post(
            self.UPLOAD_URL,
            {
                "file": [
                    SimpleUploadedFile("one.jpg", jpg_bytes, content_type="image/jpeg"),
                    SimpleUploadedFile("two.jpg", jpg_bytes, content_type="image/jpeg"),
                ]
            },
            format="multipart",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(multi_resp.status_code, 400)
        self.assertEqual(self._stored_files(), [])

    def test_rejects_oversized_files_server_side_with_413(self):
        client, csrf = self._staff_client()
        max_bytes = settings.MEDIA_UPLOAD_MAX_BYTES
        self.assertEqual(max_bytes, 2 * 1024 * 1024)

        # Exactly 1 byte over 2 MB
        over_by_one = b"\xff\xd8\xff" + (b"\x00" * (max_bytes - 2))
        self.assertEqual(len(over_by_one), max_bytes + 1)
        resp_one = self._upload(
            client,
            SimpleUploadedFile("too-big.jpg", over_by_one, content_type="image/jpeg"),
            csrf=csrf,
        )
        self.assertEqual(resp_one.status_code, 413)

        # Real 3 MB payload triggers early Content-Length 413 rejection
        large_payload = b"\xff\xd8\xff" + (b"\x00" * (3 * 1024 * 1024))
        early_resp = self._upload(
            client,
            SimpleUploadedFile("three-mb.jpg", large_payload, content_type="image/jpeg"),
            csrf=csrf,
        )
        self.assertEqual(early_resp.status_code, 413)
        self.assertEqual(self._stored_files(), [])

    def test_rejects_excessive_dimensions_and_decompression_bombs(self):
        client, csrf = self._staff_client()

        # Width exceeds 4096px (5000 x 100)
        wide_png = _make_minimal_png_with_header_dimensions(5000, 100)
        resp_wide = self._upload(
            client,
            SimpleUploadedFile("too-wide.png", wide_png, content_type="image/png"),
            csrf=csrf,
        )
        self.assertEqual(resp_wide.status_code, 400)

        # Pixel count exceeds 16,000,000 (4096 x 4096 = 16,777,216)
        dense_png = _make_minimal_png_with_header_dimensions(4096, 4096)
        resp_dense = self._upload(
            client,
            SimpleUploadedFile("too-many-pixels.png", dense_png, content_type="image/png"),
            csrf=csrf,
        )
        self.assertEqual(resp_dense.status_code, 400)

        # Decompression bomb claiming 20000 x 20000 (400 MP > Pillow MAX_IMAGE_PIXELS)
        bomb_png = _make_minimal_png_with_header_dimensions(20000, 20000)
        resp_bomb = self._upload(
            client,
            SimpleUploadedFile("bomb.png", bomb_png, content_type="image/png"),
            csrf=csrf,
        )
        self.assertEqual(resp_bomb.status_code, 400)
        self.assertEqual(self._stored_files(), [])

    def test_rejects_path_traversal_and_malicious_filenames(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes()

        # Defense-in-depth validator directly rejects every traversal/control filename
        direct_bad_names = [
            "../../etc/passwd.jpg",
            "..\\..\\windows\\win.jpg",
            "nested/dir/photo.jpg",
            "nested\\dir\\photo.jpg",
            "evil\x00.jpg",
            ".hidden.jpg",
            "foo..bar.jpg",
            "bad\nname.jpg",
        ]
        for bad_name in direct_bad_names:
            with self.subTest(direct_filename=bad_name):
                buf = io.BytesIO(jpg_bytes)
                raw_upload = SimpleNamespace(
                    name=bad_name,
                    content_type="image/jpeg",
                    size=len(jpg_bytes),
                    read=buf.read,
                    seek=buf.seek,
                )
                with self.assertRaises(MediaValidationError):
                    validate_and_reencode_image(raw_upload)

        # HTTP multipart uploads with invalid/hidden/double-dot names are rejected with 400
        http_rejected_names = [
            "../../etc/passwd",
            "../evil.svg",
            ".hidden.jpg",
            "foo..bar.jpg",
        ]
        for bad_name in http_rejected_names:
            with self.subTest(http_rejected=bad_name):
                uploaded = SimpleUploadedFile("placeholder.jpg", jpg_bytes, content_type="image/jpeg")
                uploaded.name = bad_name
                resp = self._upload(client, uploaded, csrf=csrf)
                self.assertEqual(resp.status_code, 400, f"{bad_name!r}: {resp.content}")
        self.assertEqual(self._stored_files(), [])

        # Even when Django's MultiPartParser strips leading path prefixes (RFC/IE compat)
        # before the view sees the upload, storage ALWAYS generates a UUID path strictly
        # inside MEDIA_ROOT/uploads/YYYY/MM/ and never uses any client filename fragment.
        traversal_with_valid_jpg = SimpleUploadedFile("placeholder.jpg", jpg_bytes, content_type="image/jpeg")
        traversal_with_valid_jpg.name = "../../etc/passwd.jpg"
        resp = self._upload(client, traversal_with_valid_jpg, csrf=csrf)
        self.assertIn(resp.status_code, (400, 201))
        if resp.status_code == 201:
            payload = resp.json()
            self.assertRegex(payload["url"], SAFE_URL_RE)
            self.assertRegex(payload["filename"], UUID_FILENAME_RE)
            self.assertNotIn("passwd", payload["url"])
            self.assertNotIn("etc", payload["url"])
            self.assertNotIn("..", payload["url"])
            stored = self._stored_files()
            self.assertEqual(len(stored), 1)
            self.assertTrue(stored[0].resolve().is_relative_to(Path(self.temp_media_dir.name).resolve()))

    def test_rejects_non_multipart_and_malformed_multipart_requests(self):
        client, csrf = self._staff_client()

        # JSON body -> 415 Unsupported Media Type
        json_resp = client.post(
            self.UPLOAD_URL,
            {"file": "not-multipart"},
            format="json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(json_resp.status_code, 415)

        # Malformed multipart missing boundary -> 400
        malformed_resp = client.generic(
            "POST",
            self.UPLOAD_URL,
            data=b"not-a-valid-multipart-payload",
            content_type="multipart/form-data",
            HTTP_X_CSRFTOKEN=csrf,
        )
        self.assertEqual(malformed_resp.status_code, 400)

        # Invalid Content-Length header -> 400
        bad_len_resp = client.generic(
            "POST",
            self.UPLOAD_URL,
            data=b"--x--\r\n",
            content_type="multipart/form-data; boundary=x",
            HTTP_X_CSRFTOKEN=csrf,
            CONTENT_LENGTH="not-an-int",
        )
        self.assertEqual(bad_len_resp.status_code, 400)
        self.assertEqual(self._stored_files(), [])

    # ------------------------------------------------------------------
    # Storage Cleanup & No Internal Path Leakage
    # ------------------------------------------------------------------

    def test_cleans_up_orphan_file_when_post_save_step_fails_without_leaking_paths(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes()

        with patch.object(
            default_storage,
            "url",
            side_effect=RuntimeError(f"Broken storage under {self.temp_media_dir.name}"),
        ):
            resp = self._upload(
                client,
                SimpleUploadedFile("clean.jpg", jpg_bytes, content_type="image/jpeg"),
                csrf=csrf,
            )

        self.assertEqual(resp.status_code, 500)
        body_text = resp.content.decode("utf-8")
        self.assertNotIn(self.temp_media_dir.name, body_text)
        self.assertNotIn("Broken storage", body_text)
        self.assertEqual(resp.json(), {"detail": "Could not store uploaded image."})
        # File written by default_storage.save() was cleaned up automatically
        self.assertEqual(self._stored_files(), [])

    def test_storage_save_failure_returns_generic_error_without_path_leakage(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes()

        with patch.object(
            default_storage,
            "save",
            side_effect=OSError(f"Disk error at {self.temp_media_dir.name}/secret"),
        ):
            resp = self._upload(
                client,
                SimpleUploadedFile("clean.jpg", jpg_bytes, content_type="image/jpeg"),
                csrf=csrf,
            )

        self.assertEqual(resp.status_code, 500)
        body_text = resp.content.decode("utf-8")
        self.assertNotIn(self.temp_media_dir.name, body_text)
        self.assertNotIn("Disk error", body_text)
        self.assertEqual(self._stored_files(), [])

    # ------------------------------------------------------------------
    # Upload Rate Limiting (User + IP respecting NUM_PROXIES=0)
    # ------------------------------------------------------------------

    def test_upload_rate_limit_enforces_user_and_ip_throttles(self):
        self.assertEqual(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["media_upload_user"], "20/minute")
        self.assertEqual(settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]["media_upload_ip"], "30/minute")
        custom_rates = {
            **settings.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"],
            "media_upload_user": "3/minute",
            "media_upload_ip": "5/minute",
        }
        with override_settings(
            REST_FRAMEWORK={**settings.REST_FRAMEWORK, "DEFAULT_THROTTLE_RATES": custom_rates}
        ):
            api_settings.reload()
            try:
                client, csrf = self._staff_client(self.staff)
                jpg_bytes = _make_jpeg_bytes()
                for idx in range(3):
                    resp = self._upload(
                        client,
                        SimpleUploadedFile(f"ok-{idx}.jpg", jpg_bytes, content_type="image/jpeg"),
                        csrf=csrf,
                        extra_headers={"REMOTE_ADDR": "198.51.100.77", "HTTP_X_FORWARDED_FOR": f"10.0.0.{idx + 1}"},
                    )
                    self.assertEqual(resp.status_code, 201)

                # 4th upload by same staff user is throttled even with spoofed X-Forwarded-For
                throttled_user = self._upload(
                    client,
                    SimpleUploadedFile("ok-4.jpg", jpg_bytes, content_type="image/jpeg"),
                    csrf=csrf,
                    extra_headers={"REMOTE_ADDR": "198.51.100.77", "HTTP_X_FORWARDED_FOR": "10.0.0.99"},
                )
                self.assertEqual(throttled_user.status_code, 429)

                # Different staff user from the SAME REMOTE_ADDR hits the IP limit (4/min) after 1 more upload
                super_client, super_csrf = self._staff_client(self.superuser)
                resp_ip_4 = self._upload(
                    super_client,
                    SimpleUploadedFile("owner-1.jpg", jpg_bytes, content_type="image/jpeg"),
                    csrf=super_csrf,
                    extra_headers={"REMOTE_ADDR": "198.51.100.77", "HTTP_X_FORWARDED_FOR": "10.0.0.200"},
                )
                self.assertEqual(resp_ip_4.status_code, 201)

                throttled_ip = self._upload(
                    super_client,
                    SimpleUploadedFile("owner-2.jpg", jpg_bytes, content_type="image/jpeg"),
                    csrf=super_csrf,
                    extra_headers={"REMOTE_ADDR": "198.51.100.77", "HTTP_X_FORWARDED_FOR": "10.0.0.201"},
                )
                self.assertEqual(throttled_ip.status_code, 429)
            finally:
                api_settings.reload()

    # ------------------------------------------------------------------
    # PR06 Audit Follow-Up Regressions (AUD-LOW-01, AUD-LOW-02, AUD-LOW-05)
    # ------------------------------------------------------------------

    def test_aud_low_01_malformed_exif_and_pillow_decode_errors_return_400_not_500(self):
        client, csrf = self._staff_client()
        jpg_bytes = _make_jpeg_bytes(with_exif=True, orientation=6)

        error_cases = [
            ("struct_error_on_getexif", "PIL.Image.Image.getexif", struct.error("bad TIFF header")),
            ("type_error_on_transpose", "PIL.ImageOps.exif_transpose", TypeError("bad orientation tag")),
            ("key_error_on_getexif", "PIL.Image.Image.getexif", KeyError(274)),
            ("zlib_error_on_load", "PIL.Image.Image.load", zlib.error("corrupt deflate stream")),
            ("overflow_error_on_load", "PIL.Image.Image.load", OverflowError("exif tag overflow")),
            ("zero_division_on_getexif", "PIL.Image.Image.getexif", ZeroDivisionError("rational 0/0")),
        ]
        for label, target, exc in error_cases:
            with self.subTest(case=label), patch(target, side_effect=exc):
                resp = self._upload(
                    client,
                    SimpleUploadedFile(f"{label}.jpg", jpg_bytes, content_type="image/jpeg"),
                    csrf=csrf,
                )
                self.assertEqual(resp.status_code, 400, resp.content)
                self.assertIn("detail", resp.json())

        # Non-integer EXIF orientation value does not crash transpose and still produces clean stripped JPEG
        real_getexif = Image.Image.getexif
        calls = {"count": 0}

        def _non_int_first_exif(img_self):
            calls["count"] += 1
            if calls["count"] == 1:
                return {274: "not-an-int"}
            return real_getexif(img_self)

        with patch("PIL.Image.Image.getexif", autospec=True, side_effect=_non_int_first_exif):
            resp_non_int = self._upload(
                client,
                SimpleUploadedFile("non-int-orient.jpg", jpg_bytes, content_type="image/jpeg"),
                csrf=csrf,
            )
            self.assertEqual(resp_non_int.status_code, 201, resp_non_int.content)

    def test_aud_low_02_decompression_bomb_rejection_does_not_mutate_global_warnings(self):
        import warnings

        client, csrf = self._staff_client()
        filters_before = list(warnings.filters)

        # 100 MP header (Pillow warning band) and 400 MP header (Pillow error band)
        for label, width, height in (
            ("warning_band_100mp", 10000, 10000),
            ("error_band_400mp", 20000, 20000),
        ):
            with self.subTest(case=label):
                bomb_png = _make_minimal_png_with_header_dimensions(width, height)
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", Image.DecompressionBombWarning)
                    resp = self._upload(
                        client,
                        SimpleUploadedFile(f"{label}.png", bomb_png, content_type="image/png"),
                        csrf=csrf,
                    )
                self.assertEqual(resp.status_code, 400, resp.content)

        self.assertEqual(warnings.filters, filters_before)
        self.assertEqual(self._stored_files(), [])

    def test_aud_low_05_middleware_rejects_oversized_and_invalid_content_length_before_multipart_parse(self):
        client, csrf = self._staff_client()
        oversized_len = str(settings.MEDIA_UPLOAD_MAX_BYTES + 256 * 1024)

        with patch(
            "django.http.multipartparser.MultiPartParser.parse",
            side_effect=AssertionError("MultiPartParser.parse must not run for oversized Content-Length"),
        ) as mock_parse:
            # Oversized authenticated POST is rejected with 413 before CsrfViewMiddleware / MultiPartParser
            resp_413 = client.post(
                self.UPLOAD_URL,
                data=b"x",
                content_type="multipart/form-data; boundary=----sinadia",
                HTTP_X_CSRFTOKEN=csrf,
                CONTENT_LENGTH=oversized_len,
            )
            self.assertEqual(resp_413.status_code, 413, resp_413.content)
            self.assertIn("no-store", resp_413["Cache-Control"])
            self.assertIn("file", resp_413.json())

            # Oversized unauthenticated POST without CSRF is also stopped before multipart buffering
            anon_client = APIClient(enforce_csrf_checks=True)
            resp_anon_413 = anon_client.post(
                self.UPLOAD_URL,
                data=b"x",
                content_type="multipart/form-data; boundary=----sinadia",
                CONTENT_LENGTH=oversized_len,
            )
            self.assertEqual(resp_anon_413.status_code, 413, resp_anon_413.content)

            # Invalid and negative Content-Length headers return 400 before parsing
            for bad_len in ("not-a-number", "-5"):
                with self.subTest(content_length=bad_len):
                    resp_400 = client.post(
                        self.UPLOAD_URL,
                        data=b"x",
                        content_type="multipart/form-data; boundary=----sinadia",
                        HTTP_X_CSRFTOKEN=csrf,
                        CONTENT_LENGTH=bad_len,
                    )
                    self.assertEqual(resp_400.status_code, 400, resp_400.content)
                    self.assertIn("no-store", resp_400["Cache-Control"])

            mock_parse.assert_not_called()

        self.assertEqual(self._stored_files(), [])
