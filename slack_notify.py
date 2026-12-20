"""Best-effort Slack DMs; never raises into the request path."""
import logging
import os
import re
import httpx

logger = logging.getLogger(__name__)
MENTIONS = re.compile(r'<!|@(channel|here|everyone)\b', re.I)


def clean(text, limit=300):
    text = str(text or '').replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
    text = MENTIONS.sub(lambda m: m.group(0).replace('@', '@​'), text)
    return text[:limit]


def redact(text, token):
    return str(text).replace(token, '[redacted]') if token else str(text)


async def send_dm(user_id, text):
    token = os.getenv('SLACK_BOT_TOKEN')
    if not token:
        logger.info('slack_dm_skipped user=%s text=%s', user_id, text)
        return {'ok': False, 'error': 'not configured'}
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.post('https://slack.com/api/chat.postMessage',
                                  headers={'Authorization': 'Bearer ' + token},
                                  json={'channel': user_id, 'text': text, 'unfurl_links': False, 'unfurl_media': False})
        data = r.json()
        if data.get('ok'):
            return {'ok': True, 'ts': data.get('ts'), 'error': None}
        return {'ok': False, 'error': clean(data.get('error', 'slack error'), 80)}
    except Exception as e:
        logger.warning('slack_dm_failed user=%s error=%s', user_id, redact(e, token))
        return {'ok': False, 'error': 'delivery failed'}


def sponsor_request_text(req, base_url, default_days):
    note = f"\n*Note:* {clean(req['note'])}" if req.get('note') else ''
    return (f":wave: *{clean(req['requester']['name'], 80)}* (<@{req['requester']['slack_id']}>) is asking for access to *Verlock* and named you as their Hack Club HQ voucher.\n"
            f"*YSWS program:* {clean(req['program'], 80)}{note}\n"
            f"Verlock is the desktop sandbox YSWS reviewers use to run and review submitted projects. Approving gives them {default_days} days of access; you can change the length on the next page.\n"
            f"<{base_url}/approve/{req['id']}|Review request>\n"
            f"_Only approve people you know. This request expires {req['timeout_at'][:10]} {req['timeout_at'][11:16]} UTC (1 day)._")


def approved_text(req, base_url):
    return (f":white_check_mark: *You're in.* <@{req['sponsor']}> approved your Verlock access for *{clean(req['program'], 80)}*.\n"
            f"It's active until *{(req.get('grant_expires_at') or '')[:10]}* ({req['grant_days']} days). <{base_url}/|Open Verlock>")


def rejected_text(req, cooldown_date):
    reason = f"\n{clean(req['reject_reason'], 200)}" if req.get('reject_reason') else ''
    return (f":x: <@{req['decided_by']}> didn't approve your Verlock request for *{clean(req['program'], 80)}*.{reason}\n"
            f"You can request again after {cooldown_date}. If you think this is a mistake, message them directly.")


def expired_text(req, base_url):
    return (f":hourglass: Your Verlock request for *{clean(req['program'], 80)}* wasn't answered within 1 day, so it closed. "
            f"You can send a new one any time: <{base_url}/request-access|Request access>")


def cancelled_text(req):
    return f"The Verlock request from <@{req['requester']['slack_id']}> was cancelled. Nothing to do."
