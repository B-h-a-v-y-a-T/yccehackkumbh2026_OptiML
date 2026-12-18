"""Print-ready academic notes & formulae PDF exporter using ReportLab Platypus + matplotlib Agg."""

from __future__ import annotations

import io
import re
from pathlib import Path
from xml.sax.saxutils import escape

import matplotlib

matplotlib.use("Agg")

from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from PIL import Image as PILImage
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

from .models import CodeSnippetEntry, FormulaEntry, SessionData, SessionSummary

# Academic Slate & Sky Palette
NAVY = colors.HexColor("#0F172A")
SLATE_700 = colors.HexColor("#334155")
SLATE_500 = colors.HexColor("#64748B")
SLATE_200 = colors.HexColor("#E2E8F0")
SLATE_100 = colors.HexColor("#F1F5F9")
SLATE_50 = colors.HexColor("#F8FAFC")
SKY_600 = colors.HexColor("#0284C7")
SKY_100 = colors.HexColor("#E0F2FE")
AMBER_700 = colors.HexColor("#B45309")
AMBER_100 = colors.HexColor("#FEF3C7")
RED_700 = colors.HexColor("#B91C1C")
RED_50 = colors.HexColor("#FEF2F2")
GREEN_700 = colors.HexColor("#15803D")
GREEN_50 = colors.HexColor("#F0FDF4")
CODE_BG = colors.HexColor("#0F172A")
CODE_HIGHLIGHT_BG = colors.HexColor("#1E3A5F")


def sanitize_latex_for_mathtext(latex: str) -> str:
    """Normalize LaTeX strings so matplotlib.mathtext can render common academic syntax."""
    expr = latex.strip()

    # Strip outer math delimiters
    if expr.startswith("$$") and expr.endswith("$$") and len(expr) > 4:
        expr = expr[2:-2].strip()
    elif expr.startswith("$") and expr.endswith("$") and len(expr) > 2:
        expr = expr[1:-1].strip()
    elif expr.startswith(r"\[") and expr.endswith(r"\]") and len(expr) > 4:
        expr = expr[2:-2].strip()

    # Unescape accidental double-escaped commands (e.g., \\frac -> \frac) while keeping \\ linebreaks
    expr = re.sub(r"\\\\(?=[A-Za-z])", r"\\", expr)
    expr = expr.replace(r"\\", ", ")

    # Map commands unsupported by matplotlib.mathtext to supported equivalents
    replacements = [
        (r"\text{", r"\mathrm{"),
        (r"\textbf{", r"\mathbf{"),
        (r"\textit{", r"\mathit{"),
        (r"\operatorname{", r"\mathrm{"),
        (r"\displaystyle", ""),
        (r"\limits", ""),
        (r"\dfrac", r"\frac"),
        (r"\tfrac", r"\frac"),
        (r"\implies", r"\Rightarrow"),
        (r"\iff", r"\Leftrightarrow"),
        (r"\to", r"\rightarrow"),
        (r"\le ", r"\leq "),
        (r"\ge ", r"\geq "),
        (r"\,", r"\ "),
        (r"\;", r"\ "),
        (r"\:", r"\ "),
        (r"\left(", "("),
        (r"\right)", ")"),
        (r"\left[", "["),
        (r"\right]", "]"),
        (r"\left|", "|"),
        (r"\right|", "|"),
    ]
    for src, dst in replacements:
        expr = expr.replace(src, dst)

    return expr.strip()


def render_latex_to_png(latex: str, dpi: int = 300, fontsize: int = 16) -> bytes | None:
    """Render a LaTeX expression to a trimmed 300-DPI transparent PNG, or None if invalid."""
    sanitized = sanitize_latex_for_mathtext(latex)
    if not sanitized:
        return None

    try:
        fig = Figure(figsize=(6.0, 1.2), dpi=dpi)
        canvas = FigureCanvasAgg(fig)
        fig.patch.set_alpha(0.0)
        ax = fig.add_axes([0.0, 0.0, 1.0, 1.0])
        ax.set_axis_off()
        ax.patch.set_alpha(0.0)
        ax.text(
            0.5,
            0.5,
            f"${sanitized}$",
            ha="center",
            va="center",
            fontsize=fontsize,
            color="#0F172A",
            transform=ax.transAxes,
        )
        canvas.draw()

        buf = io.BytesIO()
        fig.savefig(buf, format="png", dpi=dpi, transparent=True, bbox_inches="tight", pad_inches=0.06)
        buf.seek(0)

        with PILImage.open(buf) as pil_img:
            rgba = pil_img.convert("RGBA")
            bbox = rgba.getbbox()
            if bbox:
                rgba = rgba.crop(bbox)
            out = io.BytesIO()
            rgba.save(out, format="PNG")
            return out.getvalue()
    except Exception:
        return None


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    """Create an XML-safe ReportLab Paragraph."""
    return Paragraph(escape(text), style)


def _section_heading(title: str, styles: dict[str, ParagraphStyle]) -> list:
    return [
        Spacer(1, 8),
        Paragraph(escape(title), styles["SectionHeading"]),
        Table(
            [[""]],
            colWidths=[174 * mm],
            rowHeights=[1.5],
            style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), SKY_600)]),
        ),
        Spacer(1, 6),
    ]


class PDFExporter:
    """Generates a print-ready multi-section academic study guide PDF."""

    def __init__(self, formula_dpi: int = 300) -> None:
        self.formula_dpi = formula_dpi

    def _build_styles(self) -> dict[str, ParagraphStyle]:
        base = getSampleStyleSheet()
        return {
            "BannerTitle": ParagraphStyle(
                "BannerTitle",
                parent=base["Title"],
                fontName="Helvetica-Bold",
                fontSize=18,
                leading=22,
                textColor=colors.white,
                alignment=TA_LEFT,
            ),
            "BannerMeta": ParagraphStyle(
                "BannerMeta",
                parent=base["Normal"],
                fontName="Helvetica",
                fontSize=9.5,
                leading=13,
                textColor=colors.HexColor("#CBD5E1"),
            ),
            "SectionHeading": ParagraphStyle(
                "SectionHeading",
                parent=base["Heading2"],
                fontName="Helvetica-Bold",
                fontSize=13,
                leading=16,
                textColor=NAVY,
                spaceBefore=4,
                spaceAfter=2,
            ),
            "SubHeading": ParagraphStyle(
                "SubHeading",
                parent=base["Heading3"],
                fontName="Helvetica-Bold",
                fontSize=10.5,
                leading=14,
                textColor=NAVY,
            ),
            "Body": ParagraphStyle(
                "Body",
                parent=base["Normal"],
                fontName="Helvetica",
                fontSize=9.5,
                leading=14,
                textColor=SLATE_700,
            ),
            "Small": ParagraphStyle(
                "Small",
                parent=base["Normal"],
                fontName="Helvetica",
                fontSize=8.5,
                leading=12,
                textColor=SLATE_500,
            ),
            "Badge": ParagraphStyle(
                "Badge",
                parent=base["Normal"],
                fontName="Helvetica-Bold",
                fontSize=8,
                leading=10,
                textColor=SKY_600,
            ),
            "MonoFallback": ParagraphStyle(
                "MonoFallback",
                parent=base["Code"],
                fontName="Courier-Bold",
                fontSize=10,
                leading=14,
                textColor=NAVY,
            ),
            "CodeLine": ParagraphStyle(
                "CodeLine",
                parent=base["Code"],
                fontName="Courier",
                fontSize=8.2,
                leading=11.5,
                textColor=colors.HexColor("#E2E8F0"),
            ),
            "CodeLineHL": ParagraphStyle(
                "CodeLineHL",
                parent=base["Code"],
                fontName="Courier-Bold",
                fontSize=8.2,
                leading=11.5,
                textColor=colors.HexColor("#FDE68A"),
            ),
        }

    def _build_header_banner(
        self, session: SessionData, summary: SessionSummary, styles: dict[str, ParagraphStyle]
    ) -> list:
        mins = int(summary.duration_sec // 60)
        secs = int(round(summary.duration_sec % 60))
        dur_str = f"{mins}m {secs}s" if mins > 0 else f"{secs}s"
        date_str = session.started_at.strftime("%Y-%m-%d %H:%M UTC")
        langs = ", ".join(summary.languages)
        meta_line = f"{summary.subject}  |  {date_str}  |  Duration: {dur_str}  |  Languages: {langs}"

        topic_pills = "   •   ".join(summary.topics[:6]) if summary.topics else "General STEM"
        banner = Table(
            [
                [_p(summary.title, styles["BannerTitle"])],
                [_p(meta_line, styles["BannerMeta"])],
                [_p(f"Topics: {topic_pills}", styles["BannerMeta"])],
            ],
            colWidths=[174 * mm],
            style=TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), NAVY),
                    ("LEFTPADDING", (0, 0), (-1, -1), 14),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 14),
                    ("TOPPADDING", (0, 0), (0, 0), 14),
                    ("BOTTOMPADDING", (0, -1), (0, -1), 12),
                    ("TOPPADDING", (0, 1), (-1, -1), 3),
                    ("BOTTOMPADDING", (0, 0), (-1, -2), 2),
                    ("LINEBELOW", (0, -1), (-1, -1), 3, SKY_600),
                ]
            ),
        )
        return [banner, Spacer(1, 10)]

    def _build_formula_card(
        self, formula: FormulaEntry, styles: dict[str, ParagraphStyle]
    ) -> Table:
        png_bytes = render_latex_to_png(formula.latex, dpi=self.formula_dpi)
        if png_bytes:
            with PILImage.open(io.BytesIO(png_bytes)) as im:
                px_w, px_h = im.size
            max_w_pt = 152 * mm
            max_h_pt = 26 * mm
            scale = min(max_w_pt / max(px_w, 1), max_h_pt / max(px_h, 1), 72.0 / self.formula_dpi * 1.15)
            eq_flowable = RLImage(io.BytesIO(png_bytes), width=px_w * scale, height=px_h * scale)
            eq_flowable.hAlign = "LEFT"
        else:
            eq_flowable = Paragraph(f"<b>Eq:</b> {escape(formula.latex)}", styles["MonoFallback"])

        rows = [[_p(formula.title, styles["SubHeading"])], [eq_flowable]]
        if formula.highlight_variable:
            rows.append(
                [
                    Paragraph(
                        f"<b>Focus Variable:</b> <font color='#0284C7'>{escape(formula.highlight_variable)}</font>",
                        styles["Small"],
                    )
                ]
            )
        if formula.intuition:
            rows.append([_p(formula.intuition, styles["Body"])])

        return Table(
            rows,
            colWidths=[174 * mm],
            style=TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, -1), SLATE_50),
                    ("BOX", (0, 0), (-1, -1), 0.75, SLATE_200),
                    ("LINEBEFORE", (0, 0), (0, -1), 3, SKY_600),
                    ("LEFTPADDING", (0, 0), (-1, -1), 10),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 10),
                    ("TOPPADDING", (0, 0), (-1, -1), 5),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            ),
        )

    def _build_code_card(
        self, snippet: CodeSnippetEntry, styles: dict[str, ParagraphStyle]
    ) -> list:
        elements: list = [
            Paragraph(
                f"<b>{escape(snippet.title)}</b> <font color='#64748B'>({escape(snippet.language)})</font>",
                styles["SubHeading"],
            )
        ]
        if snippet.description:
            elements.append(_p(snippet.description, styles["Small"]))
            elements.append(Spacer(1, 3))

        hl_set = set(snippet.highlight_lines)
        code_rows: list[list[Paragraph]] = []
        style_cmds = [
            ("BACKGROUND", (0, 0), (-1, -1), CODE_BG),
            ("LEFTPADDING", (0, 0), (-1, -1), 8),
            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
            ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ]

        for idx, raw_line in enumerate(snippet.code.splitlines(), start=1):
            marker = ">" if idx in hl_set else " "
            safe_line = escape(raw_line).replace(" ", "&nbsp;") or "&nbsp;"
            line_style = styles["CodeLineHL"] if idx in hl_set else styles["CodeLine"]
            code_rows.append([Paragraph(f"{marker} {idx:02d} | {safe_line}", line_style)])
            if idx in hl_set:
                row_i = idx - 1
                style_cmds.append(("BACKGROUND", (0, row_i), (-1, row_i), CODE_HIGHLIGHT_BG))
                style_cmds.append(("LINEBEFORE", (0, row_i), (0, row_i), 3, colors.HexColor("#F59E0B")))

        if code_rows:
            elements.append(
                Table(code_rows, colWidths=[174 * mm], style=TableStyle(style_cmds))
            )
        elements.append(Spacer(1, 6))
        return elements

    def export(
        self,
        session: SessionData,
        summary: SessionSummary,
        output_path: str | Path,
    ) -> Path:
        """Render the complete academic notes & formula sheet PDF to output_path."""
        out_path = Path(output_path)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        styles = self._build_styles()

        doc = SimpleDocTemplate(
            str(out_path),
            pagesize=A4,
            leftMargin=18 * mm,
            rightMargin=18 * mm,
            topMargin=16 * mm,
            bottomMargin=16 * mm,
            title=summary.title,
            author=session.tutor_name,
        )

        story: list = []

        # 1. Header Banner
        story.extend(self._build_header_banner(session, summary, styles))

        # 2. Executive Summary & Takeaways
        story.extend(_section_heading("1. Executive Summary", styles))
        story.append(_p(summary.executive_summary, styles["Body"]))
        if summary.key_takeaways:
            story.append(Spacer(1, 5))
            for item in summary.key_takeaways:
                story.append(Paragraph(f"• {escape(item)}", styles["Body"]))

        # 3. Formulae Sheet
        if summary.formula_sheet:
            story.extend(_section_heading("2. Formulae Sheet", styles))
            for formula in summary.formula_sheet:
                story.append(self._build_formula_card(formula, styles))
                story.append(Spacer(1, 6))

        # 4. Code & Algorithm Snippets
        if summary.code_snippets:
            story.extend(_section_heading("3. Code & Algorithm Snippets", styles))
            for snippet in summary.code_snippets:
                story.extend(self._build_code_card(snippet, styles))

        # 5. Misconceptions Corrected
        if summary.misconceptions:
            story.extend(_section_heading("4. Misconceptions Corrected", styles))
            for misc in summary.misconceptions:
                box = Table(
                    [
                        [
                            Paragraph(
                                f"<b>Initial Assumption ({escape(misc.topic or summary.subject)}):</b> {escape(misc.initial_assumption)}",
                                styles["Body"],
                            ),
                            Paragraph(
                                f"<b>Correct Concept:</b> {escape(misc.correct_concept)}",
                                styles["Body"],
                            ),
                        ]
                    ],
                    colWidths=[87 * mm, 87 * mm],
                    style=TableStyle(
                        [
                            ("BACKGROUND", (0, 0), (0, 0), RED_50),
                            ("BACKGROUND", (1, 0), (1, 0), GREEN_50),
                            ("BOX", (0, 0), (-1, -1), 0.75, SLATE_200),
                            ("LINEBEFORE", (0, 0), (0, 0), 3, RED_700),
                            ("LINEBEFORE", (1, 0), (1, 0), 3, GREEN_700),
                            ("LEFTPADDING", (0, 0), (-1, -1), 8),
                            ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                            ("TOPPADDING", (0, 0), (-1, -1), 6),
                            ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
                            ("VALIGN", (0, 0), (-1, -1), "TOP"),
                        ]
                    ),
                )
                story.append(box)
                story.append(Spacer(1, 5))

        # 6. Key STEM Vocabulary & Mastery Progress
        if summary.vocabulary or summary.mastery_progress:
            story.extend(_section_heading("5. Key STEM Vocabulary & Mastery Progress", styles))
            if summary.vocabulary:
                vocab_rows = [[_p("Term", styles["SubHeading"]), _p("Definition", styles["SubHeading"])]]
                for v in summary.vocabulary:
                    vocab_rows.append([_p(v.term, styles["SubHeading"]), _p(v.definition, styles["Body"])])
                story.append(
                    Table(
                        vocab_rows,
                        colWidths=[48 * mm, 126 * mm],
                        style=TableStyle(
                            [
                                ("BACKGROUND", (0, 0), (-1, 0), SLATE_100),
                                ("GRID", (0, 0), (-1, -1), 0.5, SLATE_200),
                                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                                ("TOPPADDING", (0, 0), (-1, -1), 4),
                                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                            ]
                        ),
                    )
                )
                story.append(Spacer(1, 6))

            if summary.mastery_progress:
                m_rows = [
                    [
                        _p("Topic", styles["SubHeading"]),
                        _p("Score", styles["SubHeading"]),
                        _p("Status", styles["SubHeading"]),
                    ]
                ]
                for m in summary.mastery_progress:
                    m_rows.append(
                        [
                            _p(m.topic, styles["Body"]),
                            _p(f"{int(round(m.score * 100))}%", styles["Body"]),
                            _p(m.resolved_status(), styles["SubHeading"]),
                        ]
                    )
                story.append(
                    Table(
                        m_rows,
                        colWidths=[96 * mm, 34 * mm, 44 * mm],
                        style=TableStyle(
                            [
                                ("BACKGROUND", (0, 0), (-1, 0), SKY_100),
                                ("GRID", (0, 0), (-1, -1), 0.5, SLATE_200),
                                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                                ("TOPPADDING", (0, 0), (-1, -1), 4),
                                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                            ]
                        ),
                    )
                )

        # 7. Conversation Highlights & Revision Practice
        if summary.conversation_highlights or summary.revision_questions:
            story.extend(_section_heading("6. Conversation Highlights & Revision Practice", styles))
            for h in summary.conversation_highlights[:10]:
                role = "Student" if h.speaker == "student" else "Tutor"
                tag = " (interrupted)" if h.was_interrupted else ""
                story.append(
                    Paragraph(
                        f"<b>[{h.timestamp_sec:05.1f}s] {role}{escape(tag)}:</b> {escape(h.text)}",
                        styles["Body"],
                    )
                )
                story.append(Spacer(1, 2))

            if summary.revision_questions:
                story.append(Spacer(1, 6))
                story.append(_p("Practice & Revision Questions", styles["SubHeading"]))
                for idx, q in enumerate(summary.revision_questions, start=1):
                    story.append(Paragraph(f"{idx}. {escape(q)}", styles["Body"]))

        doc.build(story)
        return out_path
