"""One persistent member/admin allowlist, with a one-time legacy migration."""
import os
from datetime import datetime, timedelta, timezone
from threading import RLock
from state_store import load_state, update_state

ACCESS_FILE = 'access.json'
access_lock = RLock()


def load_access():
    with access_lock:
        people = load_state(ACCESS_FILE, None)
        if people is not None:
            return people
        # Preserve existing access while retiring organizations and ENV-only roles.
        migrated = {}

        def add(slack_id, role, email=None):
            slack_id = slack_id.strip()
            if not slack_id:
                return
            old = migrated.get(slack_id, {})
            migrated[slack_id] = {'slack_id': slack_id, 'role': 'admin' if role == 'admin' or old.get('role') == 'admin' else 'member'}
            if email or old.get('email'):
                migrated[slack_id]['email'] = email or old['email']

        for person in load_state('users.json', []):
            add(person['slack_id'], person.get('role', 'member'), person.get('email'))
        for organization in load_state('organizations.json', []):
            for slack_id in organization.get('users', []):
                add(slack_id, 'member')
            for slack_id in organization.get('admins', []):
                add(slack_id, 'admin')
        for slack_id in os.getenv('ADMIN_USERS', '').split(','):
            add(slack_id, 'admin')
        people = sorted(migrated.values(), key=lambda p: p['slack_id'])
        return update_state(ACCESS_FILE, None, lambda current: people if current is None else current)


def utcnow():
    return datetime.now(timezone.utc)


def iso(moment):
    return moment.astimezone(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def parse_time(value):
    try:
        moment = datetime.fromisoformat(value.replace('Z', '+00:00'))
    except (AttributeError, ValueError):
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def is_expired(person, now=None):
    if person.get('role') == 'admin' or not person.get('expires_at'):
        return False
    expires = parse_time(person['expires_at'])
    return expires is not None and expires <= (now or utcnow())


def get_person(slack_id):
    return next((p for p in load_access() if p['slack_id'] == slack_id), None)


def role_for(slack_id):
    person = get_person(slack_id)
    return person['role'] if person and not is_expired(person) else None


def grant_access(people, slack_id, days, via, granted_by, request_id=None, program=None, email=None, now=None):
    """Return (people, expires_at); idempotent per request, never shortens or downgrades."""
    now = now or utcnow()
    existing = next((p for p in people if p['slack_id'] == slack_id), None)
    if existing and existing['role'] == 'admin':
        return people, None
    if existing and request_id and existing.get('request_id') == request_id:
        return people, existing.get('expires_at')
    if existing and via == 'hq' and not is_expired(existing, now):
        return people, existing.get('expires_at')
    row = {'slack_id': slack_id, 'role': 'member', 'granted_at': iso(now), 'granted_via': via}
    if email or (existing or {}).get('email'):
        row['email'] = email or existing['email']
    for key, value in (('granted_by', granted_by), ('request_id', request_id), ('program', program)):
        if value:
            row[key] = value
    if days:
        current = parse_time((existing or {}).get('expires_at'))
        if existing and not existing.get('expires_at'):
            return people, None
        row['expires_at'] = iso(max(current or now, now) + timedelta(days=days))
    return [p for p in people if p['slack_id'] != slack_id] + [row], row.get('expires_at')


def revoke_hq_grant(people, slack_id):
    return [p for p in people if not (p['slack_id'] == slack_id and p['role'] == 'member' and p.get('granted_via') == 'hq')]


def update_access(change):
    load_access()
    return update_state(ACCESS_FILE, [], lambda people: sorted(change(people), key=lambda p: p['slack_id']))
