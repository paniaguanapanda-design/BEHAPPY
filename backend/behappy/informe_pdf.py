"""Informe PDF de un diagnostico (BeHappy Pro).

La app pide un enlace firmado que dura unos minutos (POST /pdf-link) y lo abre: asi la descarga funciona igual en la web,
en el movil y en la app instalada, sin tener que mandar la cabecera Authorization desde el navegador.
Fuentes estandar del PDF (latin-1): sirven para italiano, español, francés y portugués; € se escribe «EUR».
"""
import io
from datetime import timedelta
from typing import Optional

import jwt
from fastapi import APIRouter, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response

from . import storage
from .cliente_pro import is_pro
from .core import JWT_SECRET, db, logger, now
from .security import current_user, rate_limit

router = APIRouter(prefix="/api")

LINK_MINUTES = 10

L = {
    "it": {"report": "Rapporto di diagnosi", "made": "Diagnosi del", "diff": "Difficoltà", "easy": "Facile", "medium": "Media",
           "expert": "Da professionista", "time": "Tempo stimato", "seen": "Cosa si vede", "desc": "Diagnosi", "safety": "Sicurezza",
           "mat": "Materiali", "qty": "Quantità", "cost": "Costo stimato", "total": "Totale stimato", "tools": "Attrezzi",
           "steps": "Passo dopo passo", "causes": "Cosa può essere", "cause_pro": "Serve uno specialista.", "pro": "Quando chiamare un professionista",
           "foot": "Diagnosi orientativa fatta con l'IA di BeHappy. I costi sono una stima: i prezzi reali cambiano da negozio a negozio."},
    "es": {"report": "Informe de diagnóstico", "made": "Diagnóstico del", "diff": "Dificultad", "easy": "Fácil", "medium": "Media",
           "expert": "Para profesional", "time": "Tiempo estimado", "seen": "Qué se ve", "desc": "Diagnóstico", "safety": "Seguridad",
           "mat": "Materiales", "qty": "Cantidad", "cost": "Coste estimado", "total": "Total estimado", "tools": "Herramientas",
           "steps": "Paso a paso", "causes": "Qué puede ser", "cause_pro": "Necesita un especialista.", "pro": "Cuándo llamar a un profesional",
           "foot": "Diagnóstico orientativo hecho con la IA de BeHappy. Los costes son una estimación: el precio real cambia según la tienda."},
    "en": {"report": "Diagnosis report", "made": "Diagnosis of", "diff": "Difficulty", "easy": "Easy", "medium": "Medium",
           "expert": "For a professional", "time": "Estimated time", "seen": "What we see", "desc": "Diagnosis", "safety": "Safety",
           "mat": "Materials", "qty": "Quantity", "cost": "Estimated cost", "total": "Estimated total", "tools": "Tools",
           "steps": "Step by step", "causes": "What it could be", "cause_pro": "Needs a specialist.", "pro": "When to call a professional",
           "foot": "Indicative diagnosis made with BeHappy AI. Costs are estimates: real prices vary from shop to shop."},
    "fr": {"report": "Rapport de diagnostic", "made": "Diagnostic du", "diff": "Difficulté", "easy": "Facile", "medium": "Moyenne",
           "expert": "Pour un professionnel", "time": "Temps estimé", "seen": "Ce qu'on voit", "desc": "Diagnostic", "safety": "Sécurité",
           "mat": "Matériaux", "qty": "Quantité", "cost": "Coût estimé", "total": "Total estimé", "tools": "Outils",
           "steps": "Étape par étape", "causes": "Ce que cela peut être", "cause_pro": "Nécessite un professionnel.", "pro": "Quand appeler un professionnel",
           "foot": "Diagnostic indicatif fait avec l'IA de BeHappy. Les coûts sont une estimation : les prix réels varient selon le magasin."},
    "pt": {"report": "Relatório de diagnóstico", "made": "Diagnóstico de", "diff": "Dificuldade", "easy": "Fácil", "medium": "Média",
           "expert": "Para profissional", "time": "Tempo estimado", "seen": "O que se vê", "desc": "Diagnóstico", "safety": "Segurança",
           "mat": "Materiais", "qty": "Quantidade", "cost": "Custo estimado", "total": "Total estimado", "tools": "Ferramentas",
           "steps": "Passo a passo", "causes": "O que pode ser", "cause_pro": "Precisa de um profissional.", "pro": "Quando chamar um profissional",
           "foot": "Diagnóstico indicativo feito com a IA da BeHappy. Os custos são uma estimativa: os preços reais variam de loja para loja."},
}

INK = (14, 42, 39)
SUN = (255, 210, 63)
MUTED = (94, 122, 117)


def txt(s) -> str:
    """Texto seguro para las fuentes estandar del PDF (latin-1)."""
    s = str(s or "").replace("€", "EUR").replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    s = s.replace("–", "-").replace("—", "-").replace("…", "...").replace("•", "-").replace("œ", "oe").replace("½", "1/2")
    return s.encode("latin-1", "replace").decode("latin-1")


def eur(v: float) -> str:
    return f"{v:.2f}".replace(".", ",") + " EUR"


def build_pdf(d: dict, lang: str, photo: Optional[bytes] = None) -> bytes:
    from fpdf import FPDF
    t = L.get(lang, L["it"])
    pdf = FPDF(format="A4")
    pdf.set_auto_page_break(True, margin=18)
    pdf.set_margins(16, 16, 16)
    pdf.add_page()
    w = pdf.w - 32

    # Cabecera amarilla
    pdf.set_fill_color(*SUN)
    pdf.rect(0, 0, pdf.w, 30, "F")
    pdf.set_xy(16, 9)
    pdf.set_text_color(*INK)
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(w / 2, 10, "BeHappy")
    pdf.set_font("Helvetica", "", 11)
    pdf.cell(w / 2, 10, txt(t["report"]), align="R")
    pdf.set_y(38)

    created = str(d.get("created_at") or "")[:10]
    if created:
        y, m, dd = (created.split("-") + ["", "", ""])[:3]
        pdf.set_font("Helvetica", "", 9)
        pdf.set_text_color(*MUTED)
        pdf.cell(w, 5, txt(f"{t['made']} {dd}/{m}/{y}"), new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(*INK)
    pdf.set_font("Helvetica", "B", 16)
    pdf.multi_cell(w, 8, txt(d.get("title") or d.get("object") or ""), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(1)
    pdf.set_font("Helvetica", "", 10)
    meta = f"{t['diff']}: {t.get(d.get('difficulty') or 'medium', '')}"
    if d.get("estimated_time") and d.get("difficulty") != "expert":
        meta += f"   ·   {t['time']}: {d['estimated_time']}"
    pdf.cell(w, 6, txt(meta.replace("·", "-")), new_x="LMARGIN", new_y="NEXT")
    pdf.ln(2)

    if photo:
        try:
            from PIL import Image
            im = Image.open(io.BytesIO(photo))
            ratio = im.height / im.width if im.width else 0.75
            pw = min(w, 70 / ratio) if ratio else w
            pdf.image(io.BytesIO(photo), x=16, w=pw, h=pw * ratio)
            pdf.ln(3)
        except Exception as e:  # una foto rara no debe impedir el informe
            logger.warning("foto del informe no incluida: %s", e)

    def section(title: str):
        pdf.ln(2)
        pdf.set_font("Helvetica", "B", 12)
        pdf.set_text_color(*INK)
        pdf.cell(w, 7, txt(title), new_x="LMARGIN", new_y="NEXT")
        pdf.set_draw_color(*SUN)
        pdf.set_line_width(0.8)
        pdf.line(16, pdf.get_y(), 16 + 24, pdf.get_y())
        pdf.ln(2)
        pdf.set_font("Helvetica", "", 10)

    def para(s: str):
        pdf.set_font("Helvetica", "", 10)
        pdf.multi_cell(w, 5.2, txt(s), new_x="LMARGIN", new_y="NEXT")

    if d.get("observed"):
        section(t["seen"])
        para(d["observed"])
    if d.get("description"):
        section(t["desc"])
        para(d["description"])
    if d.get("safety_warnings"):
        section(t["safety"])
        for s in d["safety_warnings"]:
            para(f"- {s}")

    causes = [c for c in d.get("possible_causes") or [] if isinstance(c, dict)]
    if causes:
        section(t["causes"])
        for c in causes:
            pdf.set_font("Helvetica", "B", 10)
            pdf.multi_cell(w, 5.4, txt(c.get("title")), new_x="LMARGIN", new_y="NEXT")
            para(" ".join(x for x in (c.get("detail"), c.get("fix") or t["cause_pro"]) if x))
            pdf.ln(1)

    mats = [m for m in d.get("materials") or [] if isinstance(m, dict)]
    if mats:
        section(t["mat"])
        pdf.set_font("Helvetica", "B", 9)
        pdf.set_text_color(*MUTED)
        pdf.cell(w * 0.55, 6, txt(t["mat"]))
        pdf.cell(w * 0.2, 6, txt(t["qty"]))
        pdf.cell(w * 0.25, 6, txt(t["cost"]), align="R", new_x="LMARGIN", new_y="NEXT")
        pdf.set_text_color(*INK)
        pdf.set_font("Helvetica", "", 10)
        total = 0.0
        for m in mats:
            price = m.get("price_eur")
            if isinstance(price, (int, float)):
                total += price
            y0 = pdf.get_y()
            pdf.multi_cell(w * 0.55, 6, txt(m.get("name")), new_x="RIGHT", new_y="TOP")
            y1 = pdf.get_y()
            pdf.set_xy(16 + w * 0.55, y0)
            pdf.cell(w * 0.2, 6, txt(m.get("quantity")))
            pdf.cell(w * 0.25, 6, txt(f"~ {eur(price)}" if isinstance(price, (int, float)) else "-"), align="R")
            pdf.set_xy(16, max(y1, y0 + 6))
        if total > 0:
            pdf.set_font("Helvetica", "B", 10)
            pdf.cell(w * 0.75, 7, txt(t["total"]))
            pdf.cell(w * 0.25, 7, txt(f"~ {eur(total)}"), align="R", new_x="LMARGIN", new_y="NEXT")
    if d.get("tools"):
        section(t["tools"])
        para(", ".join(str(x) for x in d["tools"]))
    steps = [s for s in d.get("steps") or [] if isinstance(s, dict)]
    if steps:
        section(t["steps"])
        for i, s in enumerate(steps, 1):
            pdf.set_font("Helvetica", "B", 10)
            pdf.multi_cell(w, 5.4, txt(f"{i}. {s.get('title') or ''}"), new_x="LMARGIN", new_y="NEXT")
            if s.get("detail"):
                para(s["detail"])
            pdf.ln(1)
    if d.get("when_to_call_pro"):
        section(t["pro"])
        para(d["when_to_call_pro"])

    pdf.ln(4)
    pdf.set_font("Helvetica", "I", 8)
    pdf.set_text_color(*MUTED)
    pdf.multi_cell(w, 4.2, txt(t["foot"] + "  app.be-happyapp.com"), new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())


@router.post("/diagnoses/{diagnosis_id}/pdf-link")
async def pdf_link(diagnosis_id: str, request: Request, lang: Optional[str] = None):
    """Enlace de descarga del informe (dura LINK_MINUTES). Solo con BeHappy Pro."""
    user = await current_user(request)
    rate_limit(f"pdf:{user['user_id']}", 30, 3600)
    if not is_pro(user):
        raise HTTPException(403, "pro_required")
    d = await db.diagnoses.find_one({"diagnosis_id": diagnosis_id}, {"_id": 0, "user_id": 1, "status": 1})
    if not d:
        raise HTTPException(404, "Not found")
    if d["user_id"] != user["user_id"]:
        raise HTTPException(403, "Forbidden")
    if d.get("status") in ("processing", "failed"):
        raise HTTPException(400, "not_ready")
    token = jwt.encode({"sub": user["user_id"], "did": diagnosis_id, "type": "pdf",
                        "exp": now() + timedelta(minutes=LINK_MINUTES)}, JWT_SECRET, algorithm="HS256")
    q = f"t={token}" + (f"&lang={lang}" if lang in L else "")
    return {"url": f"/api/diagnoses/{diagnosis_id}/pdf?{q}"}


@router.get("/diagnoses/{diagnosis_id}/pdf")
async def pdf_download(diagnosis_id: str, t: str, lang: Optional[str] = None):
    from .diagnosis import diagnosis_view
    try:
        payload = jwt.decode(t, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError:
        raise HTTPException(401, "link_expired")
    if payload.get("type") != "pdf" or payload.get("did") != diagnosis_id:
        raise HTTPException(401, "link_expired")
    user = await db.users.find_one({"user_id": payload["sub"]}, {"_id": 0})
    if not is_pro(user):
        raise HTTPException(403, "pro_required")
    d = await diagnosis_view(diagnosis_id, user, lang)
    lang = d.get("view_language") if d.get("view_language") in L else "it"
    photo = None
    if d.get("image_path"):
        try:
            photo, _ = await run_in_threadpool(storage.get_object, d["image_path"])
        except Exception as e:
            logger.warning("foto del informe no leida: %s", e)
    data = await run_in_threadpool(build_pdf, d, lang, photo)
    return Response(data, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="behappy-{diagnosis_id}.pdf"',
                             "Cache-Control": "private, no-store"})
