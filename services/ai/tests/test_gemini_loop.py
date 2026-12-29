"""The Gemini function-calling loop, with a scripted fake model (no network, no key)."""

from types import SimpleNamespace

from google.genai import types

from app.assistant import Assistant, Turn


class ScriptedModel:
    """First asks for a tool, then answers using what the tool returned."""

    def __init__(self):
        self.requests: list[list[types.Content]] = []

    async def generate_content(self, model, contents, config):
        self.requests.append(list(contents))
        if len(self.requests) == 1:
            call = types.FunctionCall(
                name="search_products", args={"query": "menu sound effects", "max_price": 20}
            )
            content = types.Content(role="model", parts=[types.Part(function_call=call)])
            return SimpleNamespace(
                function_calls=[call], candidates=[SimpleNamespace(content=content)], text=None
            )
        result = contents[-1].parts[0].function_response.response["result"]
        title = result["results"][0]["title"]
        return SimpleNamespace(function_calls=None, text=f"Te recomiendo {title}.")


class FakeTools:
    def __init__(self):
        self.calls = []

    async def call(self, ctx, name, args):
        self.calls.append((name, args))
        product = {"id": "p1", "title": "Menu Chimes", "price": 1200, "currency": "USD"}
        ctx.products["p1"] = product
        ctx.tools_used.append(name)
        return {"results": [{"id": "p1", "title": "Menu Chimes", "price": "$12.00"}]}


async def test_gemini_calls_tools_and_answers_with_their_results():
    tools = FakeTools()
    assistant = Assistant(tools, "", "gemini-test")
    model = ScriptedModel()
    assistant.client = SimpleNamespace(aio=SimpleNamespace(models=model))

    res = await assistant.reply(
        [Turn("user", "hola"), Turn("assistant", "¡Hola! ¿Qué buscas?")],
        "efectos de sonido por menos de $20",
        None,
        "USD",
        "es",
    )

    assert res["provider"] == "gemini"
    assert res["reply"] == "Te recomiendo Menu Chimes."
    assert tools.calls == [("search_products", {"query": "menu sound effects", "max_price": 20})]
    assert [p["id"] for p in res["products"]] == ["p1"]
    # History + message, then the model's call and our function response.
    first, second = model.requests
    assert [c.role for c in first] == ["user", "model", "user"]
    assert [c.role for c in second[-2:]] == ["model", "user"]


async def test_gemini_failure_falls_back_to_the_local_assistant():
    class Broken:
        async def generate_content(self, **_):
            raise RuntimeError("429 RESOURCE_EXHAUSTED")

    assistant = Assistant(FakeTools(), "", "gemini-test")
    assistant.client = SimpleNamespace(aio=SimpleNamespace(models=Broken()))
    res = await assistant.reply([], "hola", None, "USD", "es")
    assert res["provider"] == "local"
    assert res["reply"].startswith("¡Hola!")


async def test_an_overloaded_model_falls_back_to_the_second_one():
    class Overloaded:
        def __init__(self):
            self.models = []

        async def generate_content(self, model, contents, config):
            self.models.append(model)
            if model == "busy-model":
                raise RuntimeError("503 UNAVAILABLE: high demand")
            return SimpleNamespace(function_calls=None, text="¡Hola! ¿Qué buscas?")

    models = Overloaded()
    assistant = Assistant(FakeTools(), "", "busy-model", "spare-model")
    assistant.client = SimpleNamespace(aio=SimpleNamespace(models=models))
    res = await assistant.reply([], "hola", None, "USD", "es")
    assert res["provider"] == "gemini"
    assert models.models == ["busy-model", "spare-model"]


async def test_gemini_timeout_falls_back_to_local_assistant(monkeypatch):
    import asyncio

    import app.assistant as assistant_mod

    monkeypatch.setattr(assistant_mod, "GEMINI_TIMEOUT_SECONDS", 0.05)

    class Hung:
        async def generate_content(self, **_):
            await asyncio.sleep(5)

    assistant = Assistant(FakeTools(), "", "slow-model")
    assistant.client = SimpleNamespace(aio=SimpleNamespace(models=Hung()))
    res = await assistant.reply([], "hola", None, "USD", "es")
    assert res["provider"] == "local"
    assert res["reply"].startswith("¡Hola!")
