#!/usr/bin/env bash
# Reproducible Ubuntu Nginx + Gunicorn Phase 7.2 validation script (intended for
# Ubuntu 24.04 LTS VPS with packaged Nginx 1.24.x or Phase 7.4 GitHub Actions
# ubuntu-latest verification).
set -euo pipefail

DOMAIN="${SINADIA_TEST_DOMAIN:-sinadia.example.com}"
CONNECT_IP="${SINADIA_TEST_CONNECT_IP:-127.0.0.1}"
BASE_URL="${SINADIA_TEST_BASE_URL:-https://${DOMAIN}}"

verify_single_hsts_headers() {
  local path="$1"
  local headers="$2"
  local hsts_count
  hsts_count="$(printf '%s\n' "${headers}" | grep -ic '^strict-transport-security:' || true)"
  if [[ "${hsts_count}" -ne 1 ]]; then
    echo "FAIL: expected exactly 1 HSTS header on ${path}, got ${hsts_count}" >&2
    return 1
  fi
  if printf '%s\n' "${headers}" | grep -iq 'includeSubDomains\|preload'; then
    echo "FAIL: unexpected includeSubDomains/preload in HSTS on ${path}" >&2
    return 1
  fi
  if ! printf '%s\n' "${headers}" | grep -iq '^strict-transport-security:[[:space:]]*max-age=31536000\b'; then
    echo "FAIL: unexpected HSTS max-age value on ${path}" >&2
    return 1
  fi
  return 0
}

# Prove unknown SNI was rejected specifically during TLS handshake (curl exit 35 +
# TLS handshake/alert diagnostics), never accepting DNS (6), TCP refused (7),
# timeout (28), or HTTP 444 empty-reply (52) failures as proof.
verify_unknown_sni_result() {
  local curl_exit="$1"
  local http_code="$2"
  local diag="$3"
  if [[ "${curl_exit}" -ne 35 || "${http_code}" != "000" ]]; then
    echo "FAIL: unknown SNI expected TLS handshake error (curl exit 35, http_code 000), got exit=${curl_exit}, http_code=${http_code}" >&2
    return 1
  fi
  if printf '%s\n' "${diag}" | grep -iqE 'Could not resolve host|Connection refused|Failed to connect|Operation timed out|Empty reply from server'; then
    echo "FAIL: unknown SNI failure looks like DNS/TCP/timeout/HTTP error rather than TLS handshake rejection" >&2
    return 1
  fi
  if ! printf '%s\n' "${diag}" | grep -iqE '(tls|ssl|tlsv1|sslv3).*\balert\b.*(unrecognized[[:space:]_]name|handshake[[:space:]_]failure)'; then
    echo "FAIL: unknown SNI verbose diagnostics did not confirm explicit TLS alert (unrecognized_name or handshake_failure)" >&2
    return 1
  fi
  return 0
}

# Prove valid SNI + mismatched HTTP Host completed TLS with canonical SNI, sent the
# mismatched Host header, and was dropped by Nginx 444 (curl exit 52 / empty reply),
# never accepting TLS handshake failure (35) or generic TCP/DNS failure as proof.
verify_mismatched_host_result() {
  local curl_exit="$1"
  local http_code="$2"
  local diag="$3"
  if [[ "${curl_exit}" -ne 52 || "${http_code}" != "000" ]]; then
    echo "FAIL: valid SNI + mismatched Host expected Nginx 444 empty reply (curl exit 52, http_code 000), got exit=${curl_exit}, http_code=${http_code}" >&2
    return 1
  fi
  if ! printf '%s\n' "${diag}" | grep -iqE 'SSL connection using TLS'; then
    echo "FAIL: mismatched Host diagnostics did not confirm TLS handshake completion" >&2
    return 1
  fi
  if ! printf '%s\n' "${diag}" | grep -iqE '^>[[:space:]]*Host:[[:space:]]*mismatched\.invalid'; then
    echo "FAIL: mismatched Host diagnostics did not confirm HTTP Host: mismatched.invalid was sent" >&2
    return 1
  fi
  if ! printf '%s\n' "${diag}" | grep -iqE 'Empty reply from server|server returned nothing|curl: \(52\)'; then
    echo "FAIL: mismatched Host diagnostics did not confirm Nginx 444 connection drop (empty reply)" >&2
    return 1
  fi
  return 0
}

check_single_hsts() {
  local path="$1"
  local headers
  headers="$(curl -skI --resolve "${DOMAIN}:443:${CONNECT_IP}" "${BASE_URL}${path}")"
  verify_single_hsts_headers "${path}" "${headers}"
}

check_status() {
  local path="$1"
  local expected="$2"
  local actual
  actual="$(curl -sk -o /dev/null -w '%{http_code}' --resolve "${DOMAIN}:443:${CONNECT_IP}" "${BASE_URL}${path}")"
  if [[ "${actual}" != "${expected}" ]]; then
    echo "FAIL: ${path} returned HTTP ${actual}, expected ${expected}" >&2
    exit 1
  fi
}

check_unknown_sni_rejected() {
  local rogue_sni="unknown-sni.invalid"
  local diag_file
  diag_file="$(mktemp)"
  local http_code="000"
  set +e
  http_code="$(curl -svk -o /dev/null -w '%{http_code}' --resolve "${rogue_sni}:443:${CONNECT_IP}" "https://${rogue_sni}/" 2>"${diag_file}")"
  local curl_exit=$?
  set -e
  local diag
  diag="$(cat "${diag_file}")"
  rm -f "${diag_file}"
  verify_unknown_sni_result "${curl_exit}" "${http_code}" "${diag}"
}

check_mismatched_host_dropped() {
  local diag_file
  diag_file="$(mktemp)"
  local http_code="000"
  set +e
  http_code="$(curl -svk --http1.1 -o /dev/null -w '%{http_code}' --resolve "${DOMAIN}:443:${CONNECT_IP}" -H "Host: mismatched.invalid" "${BASE_URL}/" 2>"${diag_file}")"
  local curl_exit=$?
  set -e
  local diag
  diag="$(cat "${diag_file}")"
  rm -f "${diag_file}"
  verify_mismatched_host_result "${curl_exit}" "${http_code}" "${diag}"
}

main() {
  echo "==> Checking Nginx version (Ubuntu 24.04 packaged Nginx 1.24.x; >= 1.19.4 for ssl_reject_handshake)"
  nginx -v

  echo "==> Validating Nginx configuration syntax"
  nginx -t

  echo "==> Testing zero-downtime Nginx reload"
  nginx -s reload

  # Ensure BASE_URL uses the canonical DOMAIN so URL host, TLS SNI, and HTTP Host match.
  case "${BASE_URL}" in
    "https://${DOMAIN}"|"https://${DOMAIN}:"*)
      ;;
    *)
      echo "FAIL: SINADIA_TEST_BASE_URL (${BASE_URL}) must use canonical https://${DOMAIN} so URL host, TLS SNI, and HTTP Host align" >&2
      exit 1
      ;;
  esac

  echo "==> Checking canonical domain + SNI, HSTS, Admin SPA, dotfiles, media allowlist, unknown SNI, and mismatched Host"

  # 1. Canonical domain + correct SNI: expected 200 and single HSTS on public, Admin, and API
  check_status "/" "200"
  check_status "/admin/" "200"
  check_status "/api/v1/health/live/" "200"

  check_single_hsts "/"
  check_single_hsts "/admin/"
  check_single_hsts "/api/v1/health/live/"

  # 2. Unknown SNI rejected at TLS handshake (exit 35 + TLS alert) + valid SNI with mismatched Host dropped (exit 52 / 444)
  check_unknown_sni_rejected
  check_mismatched_host_dropped

  # 3. Admin SPA, missing asset 404, dotfiles, and strict media allowlist
  check_status "/admin" "301"
  check_status "/admin/menu/items" "200"
  check_status "/admin/assets/nonexistent-asset.js" "404"
  check_status "/.env" "404"
  check_status "/.git/HEAD" "404"
  check_status "/assets/.env" "404"
  check_status "/admin/.env" "404"
  check_status "/admin/assets/.git/config" "404"
  check_status "/media/uploads/.hidden" "404"
  check_status "/media/uploads/2026/12/evil.svg" "404"
  check_status "/media/quarantine/test.jpg" "404"

  echo "OK: Ubuntu Nginx Phase 7.2 checks passed."
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  main "$@"
fi
