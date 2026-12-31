#!/usr/bin/env python3
"""
AXIOM — Dukascopy .bi5 Binary Tick Decoder
Reads raw LZMA1 (.bi5) bytes from stdin and outputs JSON tick records:
  { timestamp, bid, ask, bidVolume, askVolume }
Usage:
  dukascopy_bi5_decoder.py <base_iso_utc> <point_divisor>
"""
import json
import lzma
import struct
import sys
from datetime import datetime, timedelta, timezone


def main():
    try:
        if len(sys.argv) < 3:
            print(json.dumps({"error": "Usage: dukascopy_bi5_decoder.py <base_iso_utc> <point_divisor>", "ticks": [], "count": 0}))
            sys.exit(1)

        base_iso = sys.argv[1].replace("Z", "+00:00")
        divisor = float(sys.argv[2])
        raw = sys.stdin.buffer.read()

        if not raw:
            print(json.dumps({"ticks": [], "count": 0}))
            return

        stripped = raw.lstrip()
        if stripped.startswith((b"<", b"{", b"[")):
            preview = stripped[:120].decode("utf-8", errors="replace")
            print(json.dumps({"error": f"Expected binary .bi5 payload, received text/HTML: {preview}", "ticks": [], "count": 0}))
            sys.exit(1)

        try:
            data = lzma.decompress(raw, format=lzma.FORMAT_ALONE)
        except lzma.LZMAError:
            data = lzma.decompress(raw)

        n = len(data) // 20
        base_dt = datetime.fromisoformat(base_iso).astimezone(timezone.utc)
        ticks = []

        for i in range(n):
            offset = i * 20
            ms, ask_raw, bid_raw, ask_vol, bid_vol = struct.unpack(">IIIff", data[offset : offset + 20])
            ts = (base_dt + timedelta(milliseconds=ms)).isoformat().replace("+00:00", "Z")
            bid = round(bid_raw / divisor, 6)
            ask = round(ask_raw / divisor, 6)
            ticks.append(
                {
                    "timestamp": ts,
                    "bid": bid,
                    "ask": ask,
                    "bidVolume": round(float(bid_vol), 4),
                    "askVolume": round(float(ask_vol), 4),
                }
            )

        print(json.dumps({"ticks": ticks, "count": len(ticks)}))
    except Exception as exc:
        print(json.dumps({"error": f".bi5 decode failed: {exc}", "ticks": [], "count": 0}))
        sys.exit(1)


if __name__ == "__main__":
    main()
