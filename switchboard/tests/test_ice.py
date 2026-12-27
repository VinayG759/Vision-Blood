import asyncio
import json

import httpx

from app.ice import Ice

RELAY = [{"urls": ["stun:stun.cloudflare.com:3478"]}, {"urls": ["turn:turn.cloudflare.com:3478?transport=udp"], "username": "u", "credential": "c"}]
FIND_ONLY = {"iceServers": [{"urls": ["stun:stun.cloudflare.com:3478"]}]}


def ice(handler, clock=lambda: 0.0, key="key1", token="secret"):
    return Ice(key, token, clock, httpx.MockTransport(handler))


def test_without_a_relay_key_nothing_is_asked_and_the_same_network_still_works():
    def never(_):
        raise AssertionError("no request expected")
    assert asyncio.run(ice(never, key="", token="").answer()) == FIND_ONLY


def test_the_relay_is_asked_once_an_hour_and_its_key_never_leaves_the_server():
    asked, now = [], [0.0]

    def relay(request):
        asked.append(request)
        return httpx.Response(201, json={"iceServers": RELAY})

    async def run():
        servers = ice(relay, lambda: now[0])
        first = await servers.answer()
        assert await servers.answer() == first == {"iceServers": RELAY}
        assert len(asked) == 1
        now[0] = 3601
        await servers.answer()
        assert len(asked) == 2
        assert "secret" not in json.dumps(first)

    asyncio.run(run())
    assert str(asked[0].url) == "https://rtc.live.cloudflare.com/v1/turn/keys/key1/credentials/generate-ice-servers"
    assert asked[0].headers["authorization"] == "Bearer secret"
    assert json.loads(asked[0].content) == {"ttl": 14400}


def test_a_relay_that_fails_does_not_stop_the_call():
    def down(_):
        raise httpx.ConnectError("down")
    assert asyncio.run(ice(down).answer()) == FIND_ONLY
    assert asyncio.run(ice(lambda _: httpx.Response(403)).answer()) == FIND_ONLY
    assert asyncio.run(ice(lambda _: httpx.Response(201, text="not json")).answer()) == FIND_ONLY
    assert asyncio.run(ice(lambda _: httpx.Response(201, json={"other": 1})).answer()) == FIND_ONLY
