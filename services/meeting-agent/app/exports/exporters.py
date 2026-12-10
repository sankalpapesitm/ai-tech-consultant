"""PDF and DOCX proposal exporters for Scope of Work versions."""

from io import BytesIO
from typing import Any, Dict, Optional

from docx import Document
from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


def export_deliverables_pdf(
    project_name: str,
    client_name: str,
    version_label: str,
    deliverables: Dict[str, Any],
    change_report: Optional[Dict[str, Any]] = None,
) -> bytes:
    buf = BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=44, rightMargin=44, topMargin=44, bottomMargin=44)
    styles = getSampleStyleSheet()
    story = []

    story.append(Paragraph(f"Scope of Work & Proposal — {project_name} ({version_label})", styles["Title"]))
    story.append(Paragraph(f"Client: {client_name}", styles["Heading3"]))
    story.append(Spacer(1, 10))

    story.append(Paragraph("1. Executive Summary", styles["Heading2"]))
    story.append(Paragraph(str(deliverables.get("executive_summary", "")), styles["BodyText"]))
    story.append(Spacer(1, 8))

    story.append(Paragraph("2. Technical Solution", styles["Heading2"]))
    story.append(Paragraph(str(deliverables.get("technical_solution", "")), styles["BodyText"]))
    story.append(Spacer(1, 8))

    story.append(Paragraph("3. Task Breakdown & Hour Estimates", styles["Heading2"]))
    table_data = [["ID", "Task", "Workstream", "Hours (Min/Exp/Max)", "Expected Cost"]]
    for t in deliverables.get("task_breakdown", []):
        table_data.append([
            str(t.get("task_id", "")),
            str(t.get("title", ""))[:42],
            str(t.get("workstream", "")),
            f"{t.get('hours_min', 0)} / {t.get('hours_expected', 0)} / {t.get('hours_max', 0)}",
            f"${float(t.get('cost_expected', 0)):,.2f}",
        ])
    t_widget = Table(table_data, repeatRows=1)
    t_widget.setStyle(
        TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1e293b")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("FONTSIZE", (0, 0), (-1, -1), 8),
            ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
            ("PADDING", (0, 0), (-1, -1), 4),
        ])
    )
    story.append(t_widget)
    story.append(Spacer(1, 10))

    cost = deliverables.get("cost_estimate", {})
    story.append(Paragraph("4. Cost & Timeline Summary", styles["Heading2"]))
    story.append(
        Paragraph(
            f"Expected Cost: ${float(cost.get('total_cost_expected', 0)):,.2f} "
            f"(Range: ${float(cost.get('total_cost_min', 0)):,.2f} - ${float(cost.get('total_cost_max', 0)):,.2f})",
            styles["BodyText"],
        )
    )
    story.append(Spacer(1, 8))

    for title, key in [
        ("5. Existing Product Features", "existing_product_features"),
        ("6. Custom Development Requirements", "custom_development_requirements"),
        ("7. Assumptions", "assumptions"),
        ("8. Dependencies", "dependencies"),
        ("9. Exclusions", "exclusions"),
        ("10. Risks", "risks"),
        ("11. Acceptance Criteria", "acceptance_criteria"),
    ]:
        story.append(Paragraph(title, styles["Heading2"]))
        for item in deliverables.get(key, []):
            story.append(Paragraph(f"• {item}", styles["BodyText"]))
        story.append(Spacer(1, 6))

    if change_report:
        story.append(Paragraph("12. Follow-Up Scope Change Report", styles["Heading2"]))
        story.append(Paragraph(str(change_report.get("summary", "")), styles["BodyText"]))
        story.append(Paragraph(f"Timeline Impact: {change_report.get('timeline_impact', '')}", styles["BodyText"]))

    doc.build(story)
    return buf.getvalue()


def export_deliverables_docx(
    project_name: str,
    client_name: str,
    version_label: str,
    deliverables: Dict[str, Any],
    change_report: Optional[Dict[str, Any]] = None,
) -> bytes:
    doc = Document()
    doc.add_heading(f"{project_name} — Scope of Work ({version_label})", level=0)
    doc.add_paragraph(f"Prepared for: {client_name}")

    doc.add_heading("Executive Summary", level=1)
    doc.add_paragraph(str(deliverables.get("executive_summary", "")))

    doc.add_heading("Technical Solution", level=1)
    doc.add_paragraph(str(deliverables.get("technical_solution", "")))

    doc.add_heading("Existing Product Features", level=1)
    for item in deliverables.get("existing_product_features", []):
        doc.add_paragraph(str(item), style="List Bullet")

    doc.add_heading("Custom Development Requirements", level=1)
    for item in deliverables.get("custom_development_requirements", []):
        doc.add_paragraph(str(item), style="List Bullet")

    doc.add_heading("Task Breakdown & Estimates", level=1)
    tasks = deliverables.get("task_breakdown", [])
    table = doc.add_table(rows=1, cols=5)
    table.style = "Table Grid"
    hdr = table.rows[0].cells
    hdr[0].text = "ID"
    hdr[1].text = "Task"
    hdr[2].text = "Workstream"
    hdr[3].text = "Hours (Min/Exp/Max)"
    hdr[4].text = "Expected Cost"
    for t in tasks:
        row = table.add_row().cells
        row[0].text = str(t.get("task_id", ""))
        row[1].text = str(t.get("title", ""))
        row[2].text = str(t.get("workstream", ""))
        row[3].text = f"{t.get('hours_min', 0)} / {t.get('hours_expected', 0)} / {t.get('hours_max', 0)}"
        row[4].text = f"${float(t.get('cost_expected', 0)):,.2f}"

    cost = deliverables.get("cost_estimate", {})
    doc.add_heading("Cost Estimate", level=1)
    doc.add_paragraph(
        f"Expected Total: ${float(cost.get('total_cost_expected', 0)):,.2f} "
        f"(Range: ${float(cost.get('total_cost_min', 0)):,.2f} - ${float(cost.get('total_cost_max', 0)):,.2f})"
    )

    for heading, key in [
        ("Assumptions", "assumptions"),
        ("Dependencies", "dependencies"),
        ("Exclusions", "exclusions"),
        ("Risks", "risks"),
        ("Acceptance Criteria", "acceptance_criteria"),
    ]:
        doc.add_heading(heading, level=1)
        for item in deliverables.get(key, []):
            doc.add_paragraph(str(item), style="List Bullet")

    if change_report:
        doc.add_heading("Follow-Up Scope Change Report", level=1)
        doc.add_paragraph(str(change_report.get("summary", "")))
        doc.add_paragraph(f"Timeline Impact: {change_report.get('timeline_impact', '')}")

    buf = BytesIO()
    doc.save(buf)
    return buf.getvalue()
