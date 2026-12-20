"""YSWS program names for the request form; suggestions only, never used for authorization."""
import logging
import httpx
from cachetools import TTLCache

logger = logging.getLogger(__name__)
URL = 'https://api2.hackclub.com/v0.1/Unified%20YSWS%20Projects%20DB/YSWS%20Programs'
WEIGHT_FIELD = 'Unweighted–Total'
cache = TTLCache(maxsize=1, ttl=3600)
failed = TTLCache(maxsize=1, ttl=60)


def parse_names(rows, cap=500):
    ranked = {}
    for row in rows if isinstance(rows, list) else []:
        fields = row.get('fields') if isinstance(row, dict) else None
        name = fields.get('Name') if isinstance(fields, dict) else None
        if not isinstance(name, str) or not 2 <= len(name.strip()) <= 80:
            continue
        weight = fields.get(WEIGHT_FIELD)
        weight = weight if isinstance(weight, (int, float)) and not isinstance(weight, bool) else 0
        name = name.strip()
        ranked[name] = max(weight, ranked.get(name, weight))
    return [n for n, _ in sorted(ranked.items(), key=lambda kv: (-kv[1], kv[0]))][:cap]


async def fetch_names():
    if 'names' in cache:
        return cache['names']
    if 'down' in failed:
        return []
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(URL)
            r.raise_for_status()
            names = parse_names(r.json())
    except Exception as e:
        logger.warning('ysws_programs_failed error=%s', type(e).__name__)
        failed['down'] = True
        return []
    if names:
        cache['names'] = names
    return names
