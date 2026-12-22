"""Management financial reporting & Persian PDF export views (PR10).

Authorization:
- Unauthenticated: 403 Denied.
- Ordinary staff (without manager role or reports.view_management_reports): 403 Denied.
- Authorized managers (sales_manager, expense_manager, explicit reports.view_management_reports, superuser): 200 OK.
- Every response (success and error, JSON and PDF) sets Cache-Control: no-store.
"""

from __future__ import annotations

from django.core.exceptions import ValidationError as DjangoValidationError
from django.http import HttpResponse
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsReportsViewerUser
from .pdf_export import render_financial_report_pdf
from .services import build_financial_report, get_report_filter_options


class ReportsManagementAPIView(APIView):
    """Base view enforcing manager-level report authorization and Cache-Control: no-store."""

    permission_classes = [IsReportsViewerUser]

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response["Cache-Control"] = "no-store"
        return response


def _validation_error_response(exc: DjangoValidationError) -> Response:
    if hasattr(exc, "message_dict"):
        return Response(exc.message_dict, status=status.HTTP_400_BAD_REQUEST)
    return Response({"detail": "; ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)


class FinancialReportView(ReportsManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        try:
            payload = build_financial_report(request.query_params)
        except DjangoValidationError as exc:
            return _validation_error_response(exc)
        return Response(payload)


class FinancialReportFilterOptionsView(ReportsManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        return Response(get_report_filter_options())


class FinancialReportPDFView(ReportsManagementAPIView):
    http_method_names = ["get", "head", "options"]

    def get(self, request):
        try:
            report = build_financial_report(request.query_params)
        except DjangoValidationError as exc:
            return _validation_error_response(exc)

        pdf_bytes = render_financial_report_pdf(report)
        date_from = report["filters"]["date_from"]
        date_to = report["filters"]["date_to"]
        filename = f"sinadia-financial-report-{date_from}-to-{date_to}.pdf"
        response = HttpResponse(pdf_bytes, content_type="application/pdf")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        response["Cache-Control"] = "no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
