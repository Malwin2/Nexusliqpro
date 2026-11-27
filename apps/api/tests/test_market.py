import unittest

import httpx

from market import MarketData


class MarketTests(unittest.IsolatedAsyncioTestCase):
    async def test_same_symbol_on_distinct_markets_is_not_mixed(self):
        async def provider(request):
            self.assertEqual(request.url.path, "/v5/market/tickers")
            price = {"linear": "110", "spot": "100"}[request.url.params["category"]]
            return httpx.Response(200, json={"retCode": 0, "time": 1_700_000_000_000,
                                             "result": {"list": [{"symbol": "BTCUSDT", "lastPrice": price}]}})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as client:
            markets = MarketData(client)
            spot = await markets.quotes("spot")
            linear = await markets.quotes("linear")
        self.assertEqual(spot["data"]["BTCUSDT"]["price"], "100")
        self.assertEqual(linear["data"]["BTCUSDT"]["price"], "110")
        self.assertEqual(spot["sourceTime"], 1_700_000_000_000)

    async def test_source_failure_preserves_last_observed_data_and_timestamp(self):
        async with httpx.AsyncClient(transport=httpx.MockTransport(lambda _: httpx.Response(503))) as client:
            markets = MarketData(client)
            async def good():
                return {"value": "10"}, 1_700_000_000_000, None
            async def down():
                return await markets.json("https://example.invalid")
            first = await markets.observe("key", "Test Provider", 0, good)
            failed = await markets.observe("key", "Test Provider", 0, down)
            offline = await markets.observe("new key", "Test Provider", 0, down)
        self.assertEqual(failed["state"], "STALE")
        for key in ("data", "sourceTime", "receivedAt"):
            self.assertEqual(failed[key], first[key])
        self.assertEqual(offline["state"], "API OFFLINE")
        self.assertIsNone(offline["data"])

    async def test_book_notional_retains_exchange_quote_precision(self):
        async def provider(request):
            self.assertEqual(request.url.params["limit"], "50")
            return httpx.Response(200, json={"retCode": 0, "time": 1_700_000_000_000,
                                             "result": {"b": [["100.5", "0.001"]], "a": [], "ts": 1_699_999_999_999}})
        async with httpx.AsyncClient(transport=httpx.MockTransport(provider)) as client:
            markets = MarketData(client)
            book = await markets.book("spot", "BTCUSDT", {"data": None})
        self.assertEqual(book["data"]["bids"][0]["notional"], "0.1005")
        self.assertEqual(book["sourceTime"], 1_699_999_999_999)
