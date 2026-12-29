"""Text embeddings for semantic search.

With a Gemini key the service uses `gemini-embedding-001`. Without one (local development,
CI, or when the free quota runs out) it falls back to a deterministic hashed bag of words and
character trigrams, with a small Spanish→English lexicon so Spanish queries still
find the (mostly English) catalog. Each embedder writes to its own vector collection, so
switching providers never mixes incompatible vectors.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import re
import unicodedata
from typing import Protocol

log = logging.getLogger("ai.embeddings")

CATEGORY_NAMES: dict[str, tuple[str, str]] = {
    "mods": ("mods mod", "mods modificaciones"),
    "maps": ("maps levels map", "mapas niveles"),
    "characters": ("characters character", "personajes"),
    "art-2d": ("2d art pixel", "arte 2d dibujo"),
    "models-3d": ("3d models model", "modelos 3d"),
    "audio": ("music sound audio", "musica sonido audio"),
    "ui": ("interface ui kit", "interfaz interfaces"),
    "tools": ("scripts tools code", "scripts herramientas codigo"),
    "gameplay-mods": ("gameplay mods", "mods juego"),
    "cosmetic-mods": ("cosmetic mods skins", "mods cosmeticos"),
    "levels": ("levels level", "niveles"),
    "worlds": ("world maps", "mapas mundo"),
    "sprites": ("sprites sprite animated", "sprites animados"),
    "portraits": ("portraits portrait", "retratos retrato"),
    "tilesets": ("tilesets tiles", "tilesets casillas"),
    "icons": ("icons icon", "iconos"),
    "backgrounds": ("backgrounds background", "fondos fondo"),
    "props": ("props objects", "objetos"),
    "vehicles": ("vehicles vehicle", "vehiculos"),
    "environments": ("environments scenery", "entornos escenarios"),
    "music": ("music soundtrack loops", "musica banda sonora"),
    "sound-effects": ("sound effects sfx", "efectos sonido"),
    "hud": ("hud in-game display", "hud pantalla"),
    "menus": ("menus menu screens", "menus pantallas"),
    "scripts": ("scripts script code", "scripts codigo"),
    "shaders": ("shaders shader effects", "shaders efectos"),
}

# Spanish words for game work → English catalog vocabulary (accents already stripped).
LEXICON: dict[str, str] = {
    "personaje": "character",
    "heroe": "hero character",
    "enemigo": "enemy monster",
    "monstruo": "monster enemy",
    "jefe": "boss",
    "retrato": "portrait",
    "mapa": "map",
    "nivel": "level",
    "mundo": "world",
    "mazmorra": "dungeon",
    "castillo": "castle",
    "bosque": "forest",
    "ciudad": "city town",
    "pueblo": "town village",
    "cueva": "cave",
    "isla": "island",
    "desierto": "desert",
    "nieve": "snow winter",
    "invierno": "winter snow",
    "mar": "sea ocean",
    "agua": "water",
    "fuego": "fire",
    "cielo": "sky",
    "noche": "night",
    "espacio": "space",
    "nave": "ship spaceship",
    "barco": "boat ship",
    "carro": "car vehicle",
    "coche": "car vehicle",
    "vehiculo": "vehicle",
    "arma": "weapon",
    "espada": "sword weapon",
    "escudo": "shield",
    "pocion": "potion",
    "moneda": "coin",
    "tesoro": "treasure",
    "inventario": "inventory",
    "icono": "icon",
    "fondo": "background",
    "arte": "art",
    "dibujo": "art drawing",
    "pixel": "pixel",
    "animacion": "animation animated",
    "animado": "animated animation",
    "modelo": "model",
    "casa": "house building",
    "edificio": "building",
    "arbol": "tree",
    "planta": "plant",
    "roca": "rock",
    "mueble": "furniture",
    "granja": "farm",
    "cocina": "cooking kitchen",
    "pesca": "fishing",
    "carrera": "racing race",
    "musica": "music soundtrack",
    "cancion": "music song",
    "sonido": "sound effects",
    "efecto": "effects",
    "batalla": "battle combat",
    "combate": "combat battle",
    "aventura": "adventure",
    "terror": "horror dark",
    "misterio": "mystery",
    "magia": "magic spell",
    "menu": "menu",
    "boton": "button",
    "interfaz": "interface ui hud",
    "dialogo": "dialogue",
    "guardar": "save",
    "camara": "camera",
    "codigo": "code script",
    "herramienta": "tool",
    "encargo": "commission custom",
    "comision": "commission custom",
    "personalizado": "custom commission",
    "medida": "custom commission",
    "comercial": "commercial",
    "juego": "game",
    "gratis": "cheap",
    "barato": "cheap",
}

STOPWORDS = {
    # es
    "de", "la", "el", "los", "las", "un", "una", "unos", "unas", "y", "o", "en", "para", "por",
    "con", "sin", "que", "me", "mi", "algo", "busco", "quiero", "necesito", "tienen", "hay", "del",
    "al", "lo", "se", "es", "muy", "mas", "menos",
    # en
    "the", "a", "an", "and", "or", "of", "for", "with", "to", "in", "on", "is", "it", "this",
    "that", "i", "my", "want", "need", "looking", "some", "any",
}  # fmt: skip

TOKEN = re.compile(r"[a-z0-9]+")


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.lower())
    return "".join(c for c in text if not unicodedata.combining(c))


def tokens(text: str) -> list[str]:
    out: list[str] = []
    for word in TOKEN.findall(normalize(text)):
        if word in STOPWORDS or len(word) < 2:
            continue
        out.append(word)
        expansion = LEXICON.get(word) or (LEXICON.get(word[:-1]) if word.endswith("s") else None)
        if expansion:
            out.extend(expansion.split())
    return out


def stem(word: str) -> str:
    for suffix in ("es", "s"):
        if len(word) > 4 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


class Embedder(Protocol):
    name: str
    dims: int
    version: int

    async def embed_documents(self, texts: list[str]) -> list[list[float]]: ...

    async def embed_query(self, text: str) -> list[float]: ...


class HashingEmbedder:
    """Deterministic, dependency-free embedding: signed feature hashing of words and trigrams."""

    name = "hash512"
    dims = 512
    # Bump when the lexicon or weights change: stored vectors are re-embedded on the next sync.
    version = 3

    def _bucket(self, feature: str) -> tuple[int, float]:
        digest = hashlib.blake2b(feature.encode(), digest_size=8).digest()
        value = int.from_bytes(digest, "little")
        return value % self.dims, 1.0 if (value >> 63) & 1 else -1.0

    def vector(self, text: str) -> list[float]:
        vec = [0.0] * self.dims
        for word in tokens(text):
            root = stem(word)
            index, sign = self._bucket(f"w:{root}")
            vec[index] += sign
            padded = f"#{root}#"
            for i in range(len(padded) - 2):
                index, sign = self._bucket(f"t:{padded[i : i + 3]}")
                vec[index] += 0.15 * sign
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        return [v / norm for v in vec]

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self.vector(t) for t in texts]

    async def embed_query(self, text: str) -> list[float]:
        return self.vector(text)


class GeminiEmbedder:
    dims = 768
    version = 1

    def __init__(self, api_key: str, model: str):
        from google import genai

        self.client = genai.Client(api_key=api_key)
        self.model = model
        self.name = f"gemini{self.dims}"

    async def _embed(self, texts: list[str], task: str) -> list[list[float]]:
        from google.genai import types

        out: list[list[float]] = []
        # Small batches: the free tier counts every text against a per-minute quota.
        for start in range(0, len(texts), 20):
            batch = texts[start : start + 20]
            for attempt in range(6):
                try:
                    res = await asyncio.wait_for(
                        self.client.aio.models.embed_content(
                            model=self.model,
                            contents=batch,
                            config=types.EmbedContentConfig(
                                task_type=task, output_dimensionality=self.dims
                            ),
                        ),
                        timeout=15.0,
                    )
                    break
                except Exception as error:
                    wait = retry_after(error)
                    if wait is None or attempt == 5 or task == "RETRIEVAL_QUERY":
                        raise
                    log.info("embedding quota reached, retrying in %.0f s", wait)
                    await asyncio.sleep(wait)
            for emb in res.embeddings or []:
                values = list(emb.values or [])
                norm = math.sqrt(sum(v * v for v in values)) or 1.0
                out.append([v / norm for v in values])
        return out

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return await self._embed(texts, "RETRIEVAL_DOCUMENT")

    async def embed_query(self, text: str) -> list[float]:
        return (await self._embed([text], "RETRIEVAL_QUERY"))[0]


def retry_after(error: Exception) -> float | None:
    """Seconds to wait on a Gemini rate limit (429), from its 'retry in Ns' hint; else None."""
    text = str(error)
    if "429" not in text and "RESOURCE_EXHAUSTED" not in text:
        return None
    match = re.search(r"retry in ([0-9.]+)s", text)
    return min(float(match.group(1)) + 1, 65) if match else 30


def product_text(p: dict) -> str:
    """What gets embedded for a product: the title and taxonomy weigh more than the description."""
    names = " ".join(
        " ".join(CATEGORY_NAMES.get(slug, (slug.replace("-", " "), "")))
        for slug in (p.get("category"), p.get("subcategory"))
        if slug
    )
    tags = " ".join(p.get("tags") or [])
    details = p.get("details") or {}
    made_for = [*(details.get("engines") or []), *(details.get("formats") or [])]
    if details.get("game"):
        made_for.append(details["game"].replace("-", " "))
    kind = "custom commission" if p.get("listingType") == "commission" else "asset pack"
    title = p.get("title", "")
    return "\n".join(
        [
            f"{title}. {title}. {title}.",
            f"{kind} {' '.join(made_for)}",
            f"{names} {names}",
            f"{tags} {tags}",
            (p.get("description") or "")[:1500],
        ]
    )


def make_embedder(api_key: str, model: str) -> Embedder:
    if api_key:
        log.info("using Gemini embeddings (%s)", model)
        return GeminiEmbedder(api_key, model)
    log.info("no GEMINI_API_KEY: using local hashed embeddings")
    return HashingEmbedder()
