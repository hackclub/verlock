"""Access requests: pure state transitions plus the async flows around them."""
import asyncio
import copy
import re
import secrets
import time
from datetime import timedelta
from threading import Lock
from fastapi import HTTPException
import hq
import slack_notify
from access_control import (get_person, grant_access, is_expired, iso, parse_time, role_for,
                            update_access, utcnow, load_access)
from state_store import update_state

REQUESTS_FILE = 'requests.json'
TIMEOUT = timedelta(days=1)
DEFAULT_DAYS = 20
DURATIONS = [7, 14, 20, 30, 60, 90]
MAX_ADMIN_DAYS = 3650
ID_RE = re.compile(r'req_[0-9a-f]{16}')
SLACK_ID_RE = re.compile(r'[UW][A-Z0-9]{5,31}')
STATUSES = {'pending', 'approved', 'rejected', 'expired', 'cancelled'}
RESEND_WAIT = timedelta(minutes=10)

_outbox = []
_outbox_lock = Lock()


class Reauth(HTTPException):
    def __init__(self, request_id):
        super().__init__(status_code=401, detail='Sign in again to confirm you are Hack Club HQ')
        self.reauth_url = f'/login?next=/approve/{request_id}'


def update_requests(change):
    """Apply change(reqs, now, out) after flipping overdue pending requests to expired."""
    out = {}
    flipped = []

    def wrapped(current):
        out.clear()
        flipped.clear()
        reqs = copy.deepcopy(current)
        now = utcnow()
        for r in reqs:
            if r['status'] == 'pending' and parse_time(r['timeout_at']) <= now:
                r['status'] = 'expired'
                r['decided_at'] = r['timeout_at']
                flipped.append(copy.deepcopy(r))
        cutoff = now - timedelta(days=90)
        reqs = [r for r in reqs if r['status'] == 'pending' or parse_time(r.get('decided_at') or r['created_at']) > cutoff]
        return change(reqs, now, out)

    final = update_state(REQUESTS_FILE, [], wrapped)
    if flipped:
        with _outbox_lock:
            _outbox.extend(flipped)
    return final, dict(out)


def read_requests():
    return update_requests(lambda reqs, now, out: reqs)[0]


async def flush_outbox(base_url):
    with _outbox_lock:
        batch = list(_outbox)
        _outbox.clear()
    for r in batch:
        result = await slack_notify.send_dm(r['requester']['slack_id'], slack_notify.expired_text(r, base_url))
        await asyncio.to_thread(store_dm, r['id'], 'requester_dm', result)


def store_dm(request_id, which, result):
    def change(reqs, now, out):
        for r in reqs:
            if r['id'] == request_id:
                r.setdefault('slack', {})[which] = result
        return reqs
    update_requests(change)


def rejection_cooldown(mine, now):
    rejected = [parse_time(r['decided_at']) for r in mine if r['status'] == 'rejected' and r.get('decided_at')]
    if not rejected:
        return None
    recent = [t for t in rejected if t > now - timedelta(days=30)]
    until = max(rejected) + (timedelta(days=7) if len(recent) >= 3 else timedelta(days=1))
    return until if until > now else None


def eligibility(slack_id, person, reqs, now):
    """Return (http_code, reason, cooldown_until); code None means the person may request."""
    if person and person['role'] == 'admin':
        return 409, 'You already have admin access', None
    if person and not is_expired(person, now):
        expires = parse_time(person.get('expires_at'))
        if expires is None or expires - now > timedelta(days=7):
            return 409, 'You already have access', None
    mine = [r for r in reqs if r['requester']['slack_id'] == slack_id]
    if any(r['status'] == 'pending' for r in mine):
        return 409, 'You already have a pending request', None
    until = rejection_cooldown(mine, now)
    if until:
        return 429, 'You can request again after ' + iso(until)[:10], iso(until)
    if sum(parse_time(r['created_at']) > now - timedelta(days=1) for r in mine) >= 3:
        return 429, 'Too many requests today; try again tomorrow', None
    return None, None, None


def present(r, base_url, admin=False):
    keys = ('id', 'requester', 'program', 'sponsor', 'note', 'status', 'created_at', 'timeout_at', 'decided_at',
            'decided_by', 'decided_by_source', 'grant_days', 'grant_expires_at', 'granted', 'reject_reason', 'renewal')
    out = {k: r.get(k) for k in keys}
    if admin:
        slack = r.get('slack', {})
        out['slack'] = {w: {k: slack.get(w, {}).get(k, d) for k, d in (('ok', False), ('error', None), ('skipped', False))}
                        for w in ('sponsor_dm', 'requester_dm')}
    out['expired'] = r['status'] == 'expired'
    out['approve_url'] = f"{base_url}/approve/{r['id']}"
    return out


def minimal(r):
    return {'id': r['id'], 'status': r['status'], 'expired': r['status'] == 'expired'}


def find(reqs, request_id):
    r = next((r for r in reqs if r['id'] == request_id), None) if ID_RE.fullmatch(request_id or '') else None
    if r is None:
        raise HTTPException(status_code=404, detail='Request not found')
    return r


def authorize_decision(r, account):
    """Return {'can', 'source', 'reason', 'reauth'}; roles and HQ list are read live."""
    who = account['slack_id']
    if who == r['requester']['slack_id']:
        return {'can': False, 'source': None, 'reason': "You can't decide your own request", 'reauth': False}
    if role_for(who) == 'admin':
        return {'can': True, 'source': 'admin', 'reason': None, 'reauth': False}
    if who != r['sponsor']:
        return {'can': False, 'source': None, 'reason': 'Only the named sponsor or an admin can decide this', 'reauth': False}
    if hq.is_listed(who):
        return {'can': True, 'source': 'sponsor', 'reason': None, 'reauth': False}
    if account.get('hq_email'):
        if hq.hq_fresh(account.get('hq_at'), time.time()):
            return {'can': True, 'source': 'sponsor', 'reason': None, 'reauth': False}
        return {'can': False, 'source': None, 'reason': 'Sign in again to confirm you are Hack Club HQ', 'reauth': True}
    return {'can': False, 'source': None, 'reason': "Only Hack Club HQ members can approve access", 'reauth': False}


def is_approver(slack_id):
    return hq.is_listed(slack_id) or slack_id in hq.load_hq()['seen'] or role_for(slack_id) == 'admin'


async def notify_sponsor(r, base_url):
    if await asyncio.to_thread(is_approver, r['sponsor']):
        return await slack_notify.send_dm(r['sponsor'], slack_notify.sponsor_request_text(r, base_url, DEFAULT_DAYS))
    return {'ok': False, 'error': None, 'skipped': True}


def my_latest(reqs, slack_id):
    mine = [r for r in reqs if r['requester']['slack_id'] == slack_id]
    return max(mine, key=lambda r: r['created_at']) if mine else None


def grant_for(r):
    box = {}

    def change(people):
        updated, expires = grant_access(people, r['requester']['slack_id'], r['grant_days'], 'request',
                                        r['decided_by'], r['id'], r['program'], r['requester'].get('email'))
        box['expires'] = expires
        return updated
    update_access(change)
    return box['expires']


def finish_grant(r):
    expires = grant_for(r)

    def change(reqs, now, out):
        for x in reqs:
            if x['id'] == r['id'] and x['status'] == 'approved' and not x['granted']:
                x['granted'] = True
                x['grant_expires_at'] = expires
        return reqs
    update_requests(change)


def reconcile(slack_id=None):
    for r in read_requests():
        if r['status'] == 'approved' and not r['granted'] and (slack_id is None or r['requester']['slack_id'] == slack_id):
            finish_grant(r)


async def create_request(account, program, sponsor, note, base_url):
    sponsor = (sponsor or '').strip().upper()
    if not SLACK_ID_RE.fullmatch(sponsor):
        raise HTTPException(status_code=400, detail='Enter a valid Slack member ID')
    if sponsor == account['slack_id']:
        raise HTTPException(status_code=400, detail="You can't name yourself as sponsor")
    person = await asyncio.to_thread(get_person, account['slack_id'])

    def change(reqs, now, out):
        code, reason, _ = eligibility(account['slack_id'], person, reqs, now)
        if code:
            raise HTTPException(status_code=code, detail=reason)
        r = {'id': 'req_' + secrets.token_hex(8),
             'requester': {'slack_id': account['slack_id'], 'name': account['name'], 'email': account.get('email')},
             'program': program, 'sponsor': sponsor, 'note': note, 'status': 'pending',
             'created_at': iso(now), 'timeout_at': iso(now + TIMEOUT), 'decided_at': None, 'decided_by': None,
             'decided_by_source': None, 'grant_days': None, 'grant_expires_at': None, 'granted': False,
             'reject_reason': None, 'slack': {}, 'renewal': person is not None}
        reqs.append(r)
        out['request'] = r
        return reqs
    _, out = await asyncio.to_thread(update_requests, change)
    r = out['request']
    result = await notify_sponsor(r, base_url)
    await asyncio.to_thread(store_dm, r['id'], 'sponsor_dm', result)
    await flush_outbox(base_url)
    fresh = find(await asyncio.to_thread(read_requests), r['id'])
    return present(fresh, base_url)


async def request_for(request_id, base_url=None):
    reqs = await asyncio.to_thread(read_requests)
    if base_url:
        await flush_outbox(base_url)
    return find(reqs, request_id)


async def view_request(request_id, account, base_url):
    r = await request_for(request_id, base_url)
    who = account['slack_id']
    is_requester = who == r['requester']['slack_id']
    is_sponsor = who == r['sponsor']
    is_admin = await asyncio.to_thread(role_for, who) == 'admin'
    if not (is_requester or is_sponsor or is_admin):
        raise HTTPException(status_code=403, detail="You can't view this request")
    auth = await asyncio.to_thread(authorize_decision, r, account)
    can = auth['can'] and r['status'] == 'pending'
    reason = auth['reason'] if not auth['can'] else (None if can else f"This request is already {r['status']}")
    viewer = {'can_decide': can, 'is_requester': is_requester, 'is_sponsor': is_sponsor, 'reason': reason}
    if auth['reauth']:
        viewer['reauth_url'] = f"/login?next=/approve/{r['id']}"
    if is_sponsor and not (is_requester or is_admin or auth['can']):
        return {**minimal(r), 'viewer': viewer}
    return {**present(r, base_url, is_admin), 'viewer': viewer}


def valid_days(days, source):
    if days is None:
        return DEFAULT_DAYS
    if source == 'admin':
        if not 1 <= days <= MAX_ADMIN_DAYS:
            raise HTTPException(status_code=400, detail=f'Days must be between 1 and {MAX_ADMIN_DAYS}')
    elif days not in DURATIONS:
        raise HTTPException(status_code=400, detail='Days must be one of ' + ', '.join(map(str, DURATIONS)))
    return days


async def decide_request(request_id, account, decision, days, reason, base_url, admin_only=False):
    r = await request_for(request_id)
    auth = await asyncio.to_thread(authorize_decision, r, account)
    if not auth['can']:
        if auth['reauth']:
            raise Reauth(r['id'])
        raise HTTPException(status_code=403, detail=auth['reason'])
    if admin_only and auth['source'] != 'admin':
        raise HTTPException(status_code=403, detail='Admin access required')
    approve = decision == 'approve'
    days = valid_days(days, auth['source']) if approve else None
    who = account['slack_id']

    def change(reqs, now, out):
        x = find(reqs, request_id)
        if x['status'] != 'pending':
            raise HTTPException(status_code=409, detail=f"This request is already {x['status']}")
        if auth['source'] == 'sponsor' and x['sponsor'] != who:
            raise HTTPException(status_code=409, detail='This request was reassigned')
        x.update(status='approved' if approve else 'rejected', decided_at=iso(now), decided_by=who,
                 decided_by_source=auth['source'], grant_days=days, granted=False,
                 reject_reason=None if approve else (reason or None))
        out['request'] = copy.deepcopy(x)
        return reqs
    try:
        _, out = await asyncio.to_thread(update_requests, change)
    except HTTPException as e:
        if e.status_code == 409:
            await asyncio.to_thread(reconcile)
        raise
    decided = out['request']
    if approve:
        await asyncio.to_thread(finish_grant, decided)
        decided = find(await asyncio.to_thread(read_requests), request_id)
        text = slack_notify.approved_text(decided, base_url)
    else:
        mine = [x for x in await asyncio.to_thread(read_requests) if x['requester']['slack_id'] == decided['requester']['slack_id']]
        until = rejection_cooldown(mine, utcnow()) or utcnow()
        text = slack_notify.rejected_text(decided, iso(until)[:10])
    result = await slack_notify.send_dm(decided['requester']['slack_id'], text)
    await asyncio.to_thread(store_dm, request_id, 'requester_dm', result)
    await flush_outbox(base_url)
    return present(find(await asyncio.to_thread(read_requests), request_id), base_url, auth['source'] == 'admin')


async def cancel_request(request_id, account, base_url):
    who = account['slack_id']

    def change(reqs, now, out):
        x = find(reqs, request_id)
        if x['requester']['slack_id'] != who:
            raise HTTPException(status_code=403, detail="You can't cancel this request")
        if x['status'] != 'pending':
            raise HTTPException(status_code=409, detail=f"This request is already {x['status']}")
        x.update(status='cancelled', decided_at=iso(now))
        out['request'] = copy.deepcopy(x)
        return reqs
    _, out = await asyncio.to_thread(update_requests, change)
    r = out['request']
    if r.get('slack', {}).get('sponsor_dm', {}).get('ok'):
        await slack_notify.send_dm(r['sponsor'], slack_notify.cancelled_text(r))
    await flush_outbox(base_url)
    return present(r, base_url)


async def resend_request(request_id, account, base_url):
    who = account['slack_id']
    is_admin = await asyncio.to_thread(role_for, who) == 'admin'

    def change(reqs, now, out):
        x = find(reqs, request_id)
        mine = x['requester']['slack_id'] == who
        if not (mine or is_admin):
            raise HTTPException(status_code=403, detail="You can't resend this request")
        if x['status'] != 'pending':
            raise HTTPException(status_code=409, detail=f"This request is already {x['status']}")
        last = parse_time(x.get('slack', {}).get('last_resend_at'))
        if not is_admin and last and now - last < RESEND_WAIT:
            raise HTTPException(status_code=429, detail='Please wait a few minutes before resending')
        x.setdefault('slack', {})['last_resend_at'] = iso(now)
        out['request'] = copy.deepcopy(x)
        return reqs
    _, out = await asyncio.to_thread(update_requests, change)
    r = out['request']
    result = await notify_sponsor(r, base_url)
    await asyncio.to_thread(store_dm, request_id, 'sponsor_dm', result)
    await flush_outbox(base_url)
    return present(find(await asyncio.to_thread(read_requests), request_id), base_url, is_admin)


async def reassign_request(request_id, sponsor, base_url):
    def change(reqs, now, out):
        x = find(reqs, request_id)
        if x['status'] != 'pending':
            raise HTTPException(status_code=409, detail=f"This request is already {x['status']}")
        if sponsor == x['requester']['slack_id']:
            raise HTTPException(status_code=400, detail="The requester can't be the sponsor")
        x['sponsor'] = sponsor
        x.setdefault('slack', {})['sponsor_dm'] = {'ok': False, 'error': None}
        out['request'] = copy.deepcopy(x)
        return reqs
    _, out = await asyncio.to_thread(update_requests, change)
    r = out['request']
    result = await notify_sponsor(r, base_url)
    await asyncio.to_thread(store_dm, request_id, 'sponsor_dm', result)
    await flush_outbox(base_url)
    return present(find(await asyncio.to_thread(read_requests), request_id), base_url, True)


async def list_requests(status, base_url):
    if status is not None and status not in STATUSES:
        raise HTTPException(status_code=400, detail='Unknown status')
    await asyncio.to_thread(reconcile)
    reqs = await asyncio.to_thread(read_requests)
    await flush_outbox(base_url)
    rows = [r for r in reqs if status is None or r['status'] == status]
    rows.sort(key=lambda r: r['created_at'], reverse=True)
    rows.sort(key=lambda r: r['status'] != 'pending')
    return [present(r, base_url, True) for r in rows]


async def my_state(account, base_url):
    who = account['slack_id']
    await asyncio.to_thread(reconcile, who)
    person = await asyncio.to_thread(get_person, who)
    reqs = await asyncio.to_thread(read_requests)
    await flush_outbox(base_url)
    code, reason, cooldown = eligibility(who, person, reqs, utcnow())
    latest = my_latest(reqs, who)
    expired = bool(person and is_expired(person))
    listed = await asyncio.to_thread(hq.is_listed, who)
    return {'slack_id': who, 'name': account['name'], 'email': account.get('email'),
            'role': person['role'] if person and not expired else None,
            'expires_at': person.get('expires_at') if person else None, 'expired': expired,
            'hq': listed or bool(account.get('hq_email')),
            'request': present(latest, base_url) if latest else None,
            'cooldown_until': cooldown, 'can_request': code is None, 'reason': reason}


async def programs(fetch_names):
    names = await fetch_names()
    if not names:
        reqs = await asyncio.to_thread(read_requests)
        names = sorted({r['program'] for r in reqs})
    return {'programs': names, 'default_days': DEFAULT_DAYS, 'durations': DURATIONS}


async def admin_sponsors():
    people = await asyncio.to_thread(load_access)
    admins = [p['slack_id'] for p in people if p['role'] == 'admin']
    return {'sponsors': await asyncio.to_thread(hq.sponsor_options, None, admins)}
