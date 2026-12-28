"""Paginas de BE HAPPY: leer los comentarios de cada pais y responder solo, una vez y en el idioma de cada persona."""
import urllib.parse

import httpx
import pytest

from test_pedidos import ADMIN, entorno, hace, red  # noqa: F401
from test_preregistro import api, clean_db, server  # noqa: F401
from behappy import ai, core, paginas  # noqa: E402


def cuando(dias=1):
    return hace(dias).replace("Z", "+0000")  # asi escribe Meta las fechas


def comentario(cid, texto, de="u1", dias=1, respuestas=0):
    return {"id": cid, "message": texto, "from": {"id": de, "name": "Ana"}, "created_time": cuando(dias),
            "permalink_url": f"https://www.facebook.com/{cid}", "comment_count": respuestas}


class Meta:
    """Imita la API de Meta y apunta lo que se publica."""
    def __init__(self):
        self.publicado, self.peticiones, self.fallo = [], [], None
        self.comentarios = [comentario("c1", "¿Cómo quito la humedad de la pared?"), comentario("c2", "¡Qué bonito!"),
                            comentario("c3", "¿Y mi grifo que gotea?", respuestas=1), comentario("c4", "¿Dudas? Escríbenos", de="es"),
                            comentario("c5", "¿Cómo arreglo la caldera?", dias=20)]
        self.instagram = []
        self.visitas = []

    def __call__(self, req):
        self.peticiones.append(req)
        ruta = req.url.path.split("/", 2)[2]
        if ruta == "me/accounts":
            return httpx.Response(200, json={"data": [
                {"id": "it", "name": "Be HAPPY", "access_token": "k-it"},
                {"id": "es", "name": "Be Happy España", "access_token": "k-es", "instagram_business_account": {"id": "ig", "username": "behappy.es"}},
                {"id": "z", "name": "Panadería de mi primo", "access_token": "k-z"}]})
        if req.method == "POST":
            datos = dict(urllib.parse.parse_qsl(req.content.decode()))
            r = self.fallo(req, datos) if self.fallo else None
            if r is not None:
                return r
            self.publicado.append((ruta, req.headers["authorization"], datos["message"]))
            return httpx.Response(200, json={"id": "nuevo"})
        if ruta == "es/feed":
            post = {"id": "p1", "message": "Consejos de humedad", "from": {"id": "es"}, "created_time": cuando(3),
                    "comments": {"data": self.comentarios}}
            return httpx.Response(200, json={"data": [post, *self.visitas]})
        if ruta == "ig/media":
            return httpx.Response(200, json={"data": [{"id": "m", "caption": "Moho", "permalink": "https://www.instagram.com/p/x/",
                                                       "comments": {"data": self.instagram}}]})
        return httpx.Response(200, json={"data": []})


@pytest.fixture
def meta(monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "clave-meta")
    m = Meta()
    red(monkeypatch, m)
    return m


@pytest.fixture(autouse=True)
def ia(monkeypatch):
    import json

    async def falsa(prompt, image_b64=None):
        posts = json.loads(prompt.split("Posts:\n", 1)[1])
        frances = lambda t: "Comment" in t  # noqa: E731
        return {"items": [{"n": p["n"], "pedido": "?" in p["texto"], "idioma": "fr" if frances(p["texto"]) else "es", "tema": "casa",
                           "respuesta": "Cherchez la fuite." if frances(p["texto"]) else "Busca la fuga.",
                           "invitacion": "BE HAPPY"} for p in posts]}
    monkeypatch.setattr(ai, "gemini_json", falsa)


async def ver(api):
    return (await api.get("/api/admin/pedidos", headers=ADMIN)).json()


async def test_sin_clave_no_hace_nada(api, monkeypatch):
    monkeypatch.delenv("META_ACCESS_TOKEN", raising=False)
    assert await paginas.revisar() == {"activa": False}
    d = await ver(api)
    assert d["paginas"]["conectadas"] is False and d["paginas"]["auto"] is True
    assert (await api.post("/api/admin/pedidos/paginas/revisar", headers=ADMIN)).status_code == 400


async def test_pide_la_clave_del_panel(api, meta):
    assert (await api.post("/api/admin/pedidos/paginas/revisar")).status_code == 403
    assert (await api.put("/api/admin/pedidos/paginas/auto", json={"activo": False})).status_code == 403
    assert (await api.post("/api/admin/pedidos/x/publicar")).status_code == 403


async def test_responde_solo_una_vez_a_las_dudas(api, meta):
    r = await paginas.revisar()
    assert r["nuevos"] == 1 and r["respondidos"] == 1
    ruta, clave, mensaje = meta.publicado[0]
    assert (ruta, clave) == ("c1/comments", "Bearer k-es")
    assert mensaje.startswith("Busca la fuga.") and "/es?utm_source=facebook&utm_medium=pagina" in mensaje
    assert mensaje.endswith("Respuesta automática de BE HAPPY")
    d = await ver(api)
    p = d["respondidos"][0]
    assert p["automatico"] and p["pais"] == "es" and "objeto" not in p and "cuenta" not in p
    assert d["nuevos"] == [] and d["paginas"]["avisos"] == []
    assert d["paginas"]["cuentas"] == [{"pais": "it", "nombre": "Be HAPPY", "instagram": None},
                                       {"pais": "es", "nombre": "Be Happy España", "instagram": "behappy.es"}]
    await paginas.revisar()
    assert len(meta.publicado) == 1
    assert all("clave-meta" not in str(q.url) and "k-es" not in str(q.url) for q in meta.peticiones)
    assert not any("/z/" in q.url.path for q in meta.peticiones)  # las paginas ajenas a BE HAPPY no se leen


async def test_responde_en_el_idioma_de_la_persona_no_en_el_de_la_pagina(api, meta):
    meta.comentarios = [comentario("c9", "Comment enlever la moisissure ?")]
    await paginas.revisar()
    mensaje = meta.publicado[0][2]
    assert "Cherchez" in mensaje and "be-happyapp.com/fr?" in mensaje and mensaje.endswith("Réponse automatique de BE HAPPY")
    assert (await ver(api))["respondidos"][0]["pais"] == "es"


async def test_instagram_y_publicaciones_de_visitas(api, meta):
    meta.comentarios = []
    meta.instagram = [{"id": "i1", "text": "¿Cómo quito el moho?", "username": "ana", "timestamp": cuando()},
                      {"id": "i2", "text": "¿Más dudas?", "username": "behappy.es", "timestamp": cuando()},
                      {"id": "i3", "text": "¿Y el baño?", "username": "eva", "timestamp": cuando(), "replies": {"data": [{"id": "r"}]}}]
    meta.visitas = [{"id": "v1", "message": "¿Por qué gotea mi grifo?", "from": {"id": "u7", "name": "Eva"}, "created_time": cuando()}]
    await paginas.revisar()
    assert {r for r, _, _ in meta.publicado} == {"i1/replies", "v1/comments"}


async def test_apagado_deja_la_respuesta_pendiente_y_se_publica_con_un_toque(api, meta):
    assert (await api.put("/api/admin/pedidos/paginas/auto", json={"activo": False}, headers=ADMIN)).json() == {"auto": False}
    await paginas.revisar()
    d = await ver(api)
    assert meta.publicado == [] and len(d["nuevos"]) == 1 and d["paginas"]["auto"] is False
    pid = d["nuevos"][0]["id"]
    r = await api.post(f"/api/admin/pedidos/{pid}/publicar", headers=ADMIN)
    assert r.status_code == 200 and r.json()["estado"] == "respondido" and r.json()["automatico"] is False
    assert (await api.post(f"/api/admin/pedidos/{pid}/publicar", headers=ADMIN)).status_code == 409
    assert len(meta.publicado) == 1


async def test_si_facebook_rechaza_el_enlace_va_sin_el(api, meta):
    meta.fallo = lambda req, d: httpx.Response(400, json={"error": {"code": 368}}) if "http" in d["message"] else None
    await paginas.revisar()
    assert len(meta.publicado) == 1 and "http" not in meta.publicado[0][2]


async def test_sin_confirmacion_no_se_repite(api, meta):
    def corte(req, d):
        raise httpx.ReadTimeout("corte", request=req)
    meta.fallo = corte
    await paginas.revisar()
    meta.fallo = None
    await paginas.revisar()
    d = await ver(api)
    assert meta.publicado == [] and d["nuevos"][0]["dudoso"] is True


async def test_reinicio_a_mitad_de_un_envio(api, meta):
    await core.db.admin_pedidos.insert_one({"_id": "x", "via": "paginas", "estado": "publicando", "cuenta": "es",
                                            "encontrado": hace(1), "reservado": hace(1)})
    await paginas.revisar()
    assert (await core.db.admin_pedidos.find_one({"_id": "x"}))["dudoso"] is True
    assert all(r != "x/comments" for r, _, _ in meta.publicado)


async def test_tope_diario(api, meta, monkeypatch):
    monkeypatch.setattr(paginas, "MAX_AUTO_DIA", 1)
    meta.comentarios = [comentario("a", "¿Cómo quito la humedad?"), comentario("b", "¿Cómo quito el moho?")]
    await paginas.revisar()
    await paginas.revisar()
    assert len(meta.publicado) == 1 and len((await ver(api))["nuevos"]) == 1


async def test_clave_caducada_se_avisa(api, monkeypatch):
    monkeypatch.setenv("META_ACCESS_TOKEN", "k")
    red(monkeypatch, lambda r: httpx.Response(400, json={"error": {"code": 190}}))
    await paginas.revisar()
    assert (await ver(api))["paginas"]["avisos"] == ["Meta no acepta la clave: puede que haya caducado"]
