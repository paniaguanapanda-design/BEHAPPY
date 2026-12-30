"""Pedidos de ayuda en redes: buscar en YouTube y Bluesky, preparar la respuesta y no repetir ni guardar de mas."""
import json
from datetime import timedelta

import httpx
import pytest

from test_preregistro import api, clean_db, server  # noqa: F401
from behappy import admin, ai, core, pedidos  # noqa: E402

ADMIN = {"X-Admin-Token": "test-admin-token"}
RealClient = httpx.AsyncClient


@pytest.fixture(autouse=True)
def entorno(monkeypatch):
    monkeypatch.setattr(admin, "ADMIN_TOKEN", "test-admin-token")
    for k in ("YOUTUBE_API_KEY", "THREADS_ACCESS_TOKEN", "BLUESKY_HANDLE", "BLUESKY_APP_PASSWORD"):
        monkeypatch.delenv(k, raising=False)


def hace(dias):
    return (core.now() - timedelta(days=dias)).strftime("%Y-%m-%dT%H:%M:%SZ")


def hilo(cid, texto, dias=1, respuestas=0):
    return {"id": cid, "snippet": {"totalReplyCount": respuestas, "topLevelComment": {"snippet": {
        "textDisplay": texto, "authorDisplayName": "@ana", "publishedAt": hace(dias)}}}}


HILOS = [hilo("bueno", "¿Cómo quito la humedad de la pared del baño?"), hilo("gracias", "¿Alguien más vino por la música?"),
         hilo("viejo", "¿Cómo arreglo mi grifo que gotea?", dias=40), hilo("contestado", "¿Cómo arreglo mi grifo?", respuestas=2),
         hilo("opinion", "Muy buen vídeo, me ha encantado")]


def red(monkeypatch, fn):
    """Sustituye internet por `fn` solo dentro del modulo."""
    def cliente(**kw):
        return RealClient(transport=httpx.MockTransport(fn), **kw)
    monkeypatch.setattr(pedidos.httpx, "AsyncClient", cliente)


def youtube(peticiones, hilos=HILOS):
    def responder(req):
        peticiones.append(req)
        if req.url.path.endswith("/search"):
            es = req.url.params["relevanceLanguage"] == "es"
            return httpx.Response(200, json={"items": [{"id": {"videoId": "v1"}, "snippet": {"title": "Humedad"}}] if es else []})
        return httpx.Response(200, json={"items": hilos})
    return responder


@pytest.fixture
def ia(monkeypatch):
    prompts = []

    async def falsa(prompt, image_b64=None):
        prompts.append(prompt)
        posts = json.loads(prompt.split("Posts:\n", 1)[1])
        return {"items": [{"n": p["n"], "pedido": "música" not in p["texto"], "idioma": "es", "tema": "casa",
                           "respuesta": "Mira si hay una fuga detrás. https://malo.example/x", "invitacion": "Prueba nuestra app BE HAPPY."}
                          for p in posts]}
    monkeypatch.setattr(ai, "gemini_json", falsa)
    monkeypatch.setattr(ai, "xai_json", None)  # Grok es de pago: aqui no se usa
    return prompts


async def buscar():
    assert await pedidos._empezar()
    await pedidos._buscar()


async def ver(api):
    return (await api.get("/api/admin/pedidos", headers=ADMIN)).json()


async def test_pide_la_clave(api):
    assert (await api.get("/api/admin/pedidos")).status_code == 403
    assert (await api.post("/api/admin/pedidos/buscar")).status_code == 403
    assert (await api.post("/api/admin/pedidos/manual", json={"pais": "es", "texto": "una duda"})).status_code == 403
    assert (await api.patch("/api/admin/pedidos/x", json={"estado": "nuevo"})).status_code == 403


async def test_youtube_encuentra_dudas_y_no_las_repite(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "clave-secreta")
    peticiones = []
    red(monkeypatch, youtube(peticiones))
    await buscar()
    d = await ver(api)
    assert [p["texto"] for p in d["nuevos"]] == ["¿Cómo quito la humedad de la pared del baño?"]
    p = d["nuevos"][0]
    assert p["url"] == "https://www.youtube.com/watch?v=v1&lc=bueno"
    assert p["respuesta"] == "Mira si hay una fuga detrás.\n\nPrueba nuestra app BE HAPPY."  # sin enlaces de la IA
    assert "utm_source=youtube" in p["enlaces"] and "utm_campaign=pedidos-es" in p["enlaces"] and "behappy.espana" in p["enlaces"]
    assert d["busqueda"]["nuevos"] == 1 and d["busqueda"]["avisos"] == [] and not d["busqueda"]["en_marcha"]
    assert all("clave-secreta" not in str(r.url) and r.headers["x-goog-api-key"] == "clave-secreta" for r in peticiones)
    # Lo que la IA descarta se recuerda sin guardar que escribio esa persona.
    filtrado = await core.db.admin_pedidos.find_one({"estado": "filtrado"})
    assert set(filtrado) == {"_id", "red", "estado", "encontrado", "caduca"}
    await buscar()
    assert len(ia) == 1 and len((await ver(api))["nuevos"]) == 1


def con_autor(cid, texto, canal):
    h = hilo(cid, texto)
    h["snippet"]["topLevelComment"]["snippet"]["authorChannelId"] = {"value": canal}
    return h


async def test_descarta_lo_de_fuera_de_europa(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    paises = {"canal-mx": "MX", "canal-es": "ES", "ana-ar": "AR", "ana-es": "ES"}  # "ana-nada" no dice su pais
    leidos = []

    def responder(req):
        q = req.url.params
        if req.url.path.endswith("/search"):
            videos = [("v-mx", "canal-mx"), ("v-es", "canal-es")] if q["relevanceLanguage"] == "es" else []
            return httpx.Response(200, json={"items": [{"id": {"videoId": v}, "snippet": {"title": "x", "channelId": c}} for v, c in videos]})
        if req.url.path.endswith("/channels"):
            return httpx.Response(200, json={"items": [{"id": c, "snippet": {"country": paises[c]} if c in paises else {}}
                                                       for c in q["id"].split(",")]})
        leidos.append(q["videoId"])
        return httpx.Response(200, json={"items": [con_autor(c, f"¿Cómo quito el moho de la pared {c}?", c)
                                                   for c in ("ana-ar", "ana-es", "ana-nada")]})
    red(monkeypatch, responder)
    await buscar()
    assert leidos == ["v-es"]  # del video de fuera ni se leen los comentarios
    assert {p["texto"].split()[-1] for p in (await ver(api))["nuevos"]} == {"ana-es?", "ana-nada?"}


async def test_sin_el_pais_de_los_canales_la_busqueda_sigue(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    base = youtube([], [con_autor("a", "¿Cómo quito el moho de la pared?", "ana")])
    red(monkeypatch, lambda r: httpx.Response(500, json={}) if r.url.path.endswith("/channels") else base(r))
    await buscar()
    d = await ver(api)
    assert len(d["nuevos"]) == 1 and d["busqueda"]["avisos"] == []


@pytest.mark.parametrize("marca", [{"claro": False}, {"fuera_europa": True}])
async def test_la_ia_descarta_confusos_y_lejanos_solo_al_buscar(api, monkeypatch, marca):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    red(monkeypatch, youtube([]))

    async def falsa(prompt, image_b64=None):
        return {"items": [{"n": p["n"], "pedido": True, "idioma": "es", "tema": "casa", "respuesta": "Mira la junta.", "invitacion": "", **marca}
                          for p in json.loads(prompt.split("Posts:\n", 1)[1])]}
    monkeypatch.setattr(ai, "gemini_json", falsa)
    await buscar()
    assert (await ver(api))["nuevos"] == []
    # Lo pegado a mano lo ha elegido una persona: se prepara igual.
    r = await api.post("/api/admin/pedidos/manual", headers=ADMIN, json={"pais": "es", "texto": "ayuda con el moho"})
    assert r.status_code == 200, r.text


async def test_italia_busca_mas_y_cabe_en_el_cupo(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    peticiones = []
    red(monkeypatch, youtube(peticiones))
    await buscar()
    busquedas = [r.url.params for r in peticiones if r.url.path.endswith("/search")]
    italianas = [b["q"] for b in busquedas if b["regionCode"] == "IT"]
    assert len(italianas) == len(set(italianas)) == 12 and len(busquedas) == 24
    vistas = set()
    for d in range(3):  # en tres dias salen todas
        monkeypatch.setattr(pedidos, "now", lambda d=d: core.now() + timedelta(days=d))
        vistas |= {q for _, q in pedidos._busquedas_youtube("it")}
    assert vistas == {q for lista in pedidos.BUSQUEDAS["it"].values() for q in lista}


async def test_cupo_agotado_se_avisa(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    red(monkeypatch, lambda r: httpx.Response(403, json={"error": {"errors": [{"reason": "quotaExceeded"}]}}))
    await buscar()
    assert (await ver(api))["busqueda"]["avisos"] == ["YouTube: se ha gastado el cupo gratuito de hoy"]


async def test_video_sin_comentarios_no_para_la_busqueda(api, monkeypatch, ia):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    base = youtube([])

    def responder(req):
        if req.url.path.endswith("/search"):
            r = base(req).json()
            if r["items"]:
                r["items"].insert(0, {"id": {"videoId": "cerrado"}, "snippet": {"title": "x"}})
            return httpx.Response(200, json=r)
        if req.url.params["videoId"] == "cerrado":
            return httpx.Response(403, json={"error": {"errors": [{"reason": "commentsDisabled"}]}})
        return base(req)
    red(monkeypatch, responder)
    await buscar()
    d = await ver(api)
    assert len(d["nuevos"]) == 1 and d["busqueda"]["avisos"] == []


async def test_bluesky(api, monkeypatch, ia):
    monkeypatch.setenv("BLUESKY_HANDLE", "behappy.bsky.social")
    monkeypatch.setenv("BLUESKY_APP_PASSWORD", "p")

    def responder(req):
        if req.url.path.endswith("createSession"):
            return httpx.Response(200, json={"accessJwt": "jwt"})
        assert req.headers["authorization"] == "Bearer jwt"
        posts = [{"uri": "at://did:plc:abc/app.bsky.feed.post/3k", "author": {"did": "did:plc:abc", "handle": "ana.bsky.social"},
                  "replyCount": 0, "record": {"text": "¿Cómo quito el moho de la pared?", "createdAt": hace(1)}}]
        return httpx.Response(200, json={"posts": posts if req.url.params["lang"] == "es" else []})
    red(monkeypatch, responder)
    await buscar()
    d = await ver(api)
    assert [p["url"] for p in d["nuevos"]] == ["https://bsky.app/profile/did:plc:abc/post/3k"]
    assert "utm_source=bluesky" in d["nuevos"][0]["enlaces"]


async def test_threads(api, monkeypatch, ia):
    monkeypatch.setenv("THREADS_ACCESS_TOKEN", "t")

    def responder(req):
        assert "t" == req.headers["authorization"].split()[1] and "access_token" not in str(req.url)
        post = {"id": "9", "text": "¿Cómo quito el moho de la pared?", "permalink": "https://www.threads.com/@ana/post/9", "username": "ana",
                "timestamp": hace(1).replace("Z", "+0000"), "has_replies": False}
        return httpx.Response(200, json={"data": [post, {**post, "id": "10", "has_replies": True}]})
    red(monkeypatch, responder)
    await buscar()
    assert [p["url"] for p in (await ver(api))["nuevos"]] == ["https://www.threads.com/@ana/post/9"]


async def test_clave_caducada_se_avisa_sin_parar_las_demas(api, monkeypatch, ia):
    monkeypatch.setenv("THREADS_ACCESS_TOKEN", "t")
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    base = youtube([])
    red(monkeypatch, lambda r: httpx.Response(401, json={}) if "threads" in r.url.host else base(r))
    await buscar()
    d = await ver(api)
    assert len(d["nuevos"]) == 1 and d["busqueda"]["avisos"] == ["Threads no acepta la clave: puede que haya caducado (401)"]


async def test_si_la_ia_falla_se_reintenta_otro_dia(api, monkeypatch):
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    red(monkeypatch, youtube([]))

    async def rota(*a, **k):
        raise RuntimeError("caida")
    monkeypatch.setattr(ai, "gemini_json", rota)
    await buscar()
    assert (await ver(api))["busqueda"]["avisos"] == ["La IA no ha respondido a todos"]
    assert await core.db.admin_pedidos.count_documents({}) == 0


async def test_una_busqueda_a_la_vez_y_una_al_dia(api, monkeypatch, ia):
    assert (await api.post("/api/admin/pedidos/buscar", headers=ADMIN)).status_code == 400  # sin redes conectadas
    assert await pedidos.busqueda_diaria() == {"activa": False}
    monkeypatch.setenv("YOUTUBE_API_KEY", "k")
    red(monkeypatch, youtube([]))
    assert await pedidos._empezar()
    assert (await api.post("/api/admin/pedidos/buscar", headers=ADMIN)).status_code == 409
    await pedidos._buscar()
    assert (await pedidos.busqueda_diaria())["empezada"] is False  # ya se busco hoy
    # Una busqueda cortada por un reinicio no bloquea para siempre.
    await core.db.admin_pedidos_estado.update_one({"_id": "busqueda"}, {"$set": {"en_marcha": core.iso(core.now() - timedelta(hours=1))}})
    assert (await ver(api))["busqueda"]["en_marcha"] is False
    assert await pedidos._empezar()


async def test_pedido_pegado_a_mano(api, ia):
    body = {"red": "facebook", "pais": "it", "texto": "Come tolgo la muffa dal muro?", "url": "https://www.facebook.com/share/p/1/"}
    r = await api.post("/api/admin/pedidos/manual", headers=ADMIN, json=body)
    assert r.status_code == 200, r.text
    assert "utm_source=facebook" in r.json()["enlaces"]
    assert (await api.post("/api/admin/pedidos/manual", headers=ADMIN, json=body)).status_code == 409
    assert (await api.post("/api/admin/pedidos/manual", headers=ADMIN, json={**body, "url": "javascript:alert(1)"})).status_code == 422
    nada = {"pais": "es", "texto": "¿Qué música suena en el vídeo?"}
    assert (await api.post("/api/admin/pedidos/manual", headers=ADMIN, json=nada)).status_code == 422


async def test_corregir_responder_y_descartar(api, ia):
    r = await api.post("/api/admin/pedidos/manual", headers=ADMIN, json={"pais": "es", "texto": "¿Cómo quito el moho?"})
    ruta = f"/api/admin/pedidos/{r.json()['id']}"
    assert (await api.patch(ruta, headers=ADMIN, json={"respuesta": "Mi texto"})).json()["respuesta"] == "Mi texto"
    assert (await api.patch(ruta, headers=ADMIN, json={"estado": "respondido"})).json()["respondido"]
    d = await ver(api)
    assert not d["nuevos"] and [p["respuesta"] for p in d["respondidos"]] == ["Mi texto"]
    await api.patch(ruta, headers=ADMIN, json={"estado": "descartado"})
    d = await ver(api)
    assert not d["nuevos"] and not d["respondidos"]
    assert (await api.patch(ruta, headers=ADMIN, json={})).status_code == 422
    assert (await api.patch("/api/admin/pedidos/no", headers=ADMIN, json={"estado": "nuevo"})).status_code == 404
