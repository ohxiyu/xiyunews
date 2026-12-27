"""X 接口：核对账号、上传图片、发一条推文。只试一次，并说清楚这次尝试证明了什么。"""
from __future__ import annotations

import asyncio
import base64
from dataclasses import dataclass
import hashlib
import hmac
import os
import re
import secrets
import time
from urllib.parse import parse_qsl, quote, urlsplit

import httpx

ACCOUNT = "ohxiyu"
API = "https://api.x.com/2/"
LIMIT = 280
LINK_LENGTH = 23  # X 把每个链接都算成 23
MAX_IMAGE_BYTES = 5 * 1024 * 1024
PNG = b"\x89PNG\r\n\x1a\n"
# 这些字符算 1，其余（包括中文）算 2
SINGLE = ((0x0000, 0x10FF), (0x2000, 0x200D), (0x2010, 0x201F), (0x2032, 0x2037))
# X 会把裸域名也变成链接
LINK = re.compile(r"https?://\S+|[A-Za-z0-9-]+\.[A-Za-z]{2,}")


def weight(text: str) -> int:
    """偏保守：裸域名按“原字数 + 一个链接”算。"""
    total = 0
    for link in LINK.findall(text):
        total += LINK_LENGTH
        if link.startswith("http"):
            text = text.replace(link, "", 1)
    return total + sum(1 if any(low <= ord(char) <= high for low, high in SINGLE) else 2 for char in text)


def _escape(value: str) -> str:
    return quote(str(value), safe="-._~")


def oauth_header(method: str, url: str, keys: tuple[str, str, str, str], *, nonce: str = "", timestamp: str = "") -> str:
    """OAuth 1.0a。JSON 正文不参与签名，只签方法、网址和参数。"""
    consumer_key, consumer_secret, access_token, access_secret = keys
    params = {
        "oauth_consumer_key": consumer_key, "oauth_nonce": nonce or secrets.token_hex(16), "oauth_signature_method": "HMAC-SHA1",
        "oauth_timestamp": timestamp or str(int(time.time())), "oauth_token": access_token, "oauth_version": "1.0",
    }
    split = urlsplit(url)
    pairs = sorted((_escape(k), _escape(v)) for k, v in [*parse_qsl(split.query, keep_blank_values=True), *params.items()])
    base = "&".join([method, _escape(f"{split.scheme}://{split.netloc}{split.path}"), _escape("&".join(f"{k}={v}" for k, v in pairs))])
    digest = hmac.new(f"{_escape(consumer_secret)}&{_escape(access_secret)}".encode(), base.encode(), hashlib.sha1).digest()
    params["oauth_signature"] = base64.b64encode(digest).decode()
    return "OAuth " + ", ".join(f'{_escape(k)}="{_escape(v)}"' for k, v in sorted(params.items()))


@dataclass(frozen=True)
class Outcome:
    """sent 已发出；failed 确定没发出；unknown 说不准，绝不自动重发。detail 可以公开，不含返回内容。"""
    kind: str
    detail: str
    tweet_id: str = ""


class Client:
    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.transport = transport

    async def _call(self, method: str, path: str, body: dict | None = None) -> httpx.Response:
        keys = tuple(os.getenv("X_" + name, "").strip() for name in ("CONSUMER_KEY", "CONSUMER_SECRET", "ACCESS_TOKEN", "ACCESS_SECRET"))
        if not all(keys):
            raise RuntimeError("X credentials are not fully configured")
        async with httpx.AsyncClient(timeout=30, transport=self.transport, follow_redirects=False) as client:
            return await client.request(method, API + path, headers={"Authorization": oauth_header(method, API + path, keys)}, json=body)

    async def verify(self) -> int | None:
        """确认密钥属于 @ohxiyu，返回粉丝数。这不证明有发推权限。"""
        response = await self._call("GET", "users/me?user.fields=public_metrics")
        if response.status_code != 200:
            raise RuntimeError(f"Could not verify @{ACCOUNT}: HTTP {response.status_code}")
        data = response.json().get("data") or {}
        if str(data.get("username", "")).lower() != ACCOUNT:
            raise RuntimeError(f"These credentials do not belong to @{ACCOUNT}")
        return (data.get("public_metrics") or {}).get("followers_count")

    async def upload(self, image: bytes) -> str:
        if not image.startswith(PNG) or len(image) > MAX_IMAGE_BYTES:
            raise ValueError("Invalid or oversized image")
        response = await self._call("POST", "media/upload", {"media": base64.b64encode(image).decode(), "media_category": "tweet_image"})
        if not response.is_success:
            raise RuntimeError(f"X media upload returned HTTP {response.status_code}")
        media_id = str((response.json().get("data") or {}).get("id") or "")
        if not re.fullmatch(r"[0-9]+", media_id):
            raise RuntimeError("X media upload did not return a valid ID")
        return media_id

    async def post(self, text: str = "", media_id: str = "") -> Outcome:
        if not text and not media_id or weight(text) > LIMIT:
            return Outcome("failed", "Post is empty or too long.")
        body: dict = {"text": text} if text else {}
        if media_id:
            body["media"] = {"media_ids": [media_id]}
        try:
            response = await self._call("POST", "tweets", body)
        except (httpx.ConnectError, httpx.ConnectTimeout) as error:
            return Outcome("failed", f"X request not sent: {type(error).__name__}")
        except httpx.HTTPError as error:
            return Outcome("unknown", f"X request outcome unknown: {type(error).__name__}")
        code = f"X API returned HTTP {response.status_code}."
        if response.status_code >= 500:
            return Outcome("unknown", code)
        if response.status_code >= 400:
            return Outcome("failed", code)
        try:
            tweet_id = str((response.json().get("data") or {}).get("id") or "")
        except (ValueError, AttributeError):
            tweet_id = ""
        return Outcome("sent", code, tweet_id) if tweet_id.isdecimal() else Outcome("unknown", code + " No post ID.")


if __name__ == "__main__":
    print(f"Verified @{ACCOUNT}, followers: {asyncio.run(Client().verify())}")
