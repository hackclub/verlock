"""Hack Club HQ membership: curated list plus verified @hackclub.com logins."""
import re
from access_control import iso, utcnow, parse_time
from state_store import load_state, update_state

HQ_FILE = 'hq.json'
HQ_EMAIL = re.compile(r'[^@\s]+@hackclub\.com')
HQ_FRESH_SECONDS = 15 * 60
SEEN_REFRESH_SECONDS = 3600


def is_hq_email(email, verified):
    if verified is not True or not isinstance(email, str):
        return False
    return HQ_EMAIL.fullmatch(email.strip().lower()) is not None


def normalize(state):
    state = state if isinstance(state, dict) else {}
    return {'members': list(state.get('members', [])), 'seen': dict(state.get('seen', {}))}


def load_hq():
    return normalize(load_state(HQ_FILE, None))


def update_hq(change):
    return normalize(update_state(HQ_FILE, {'members': [], 'seen': {}}, lambda current: change(normalize(current))))


def is_listed(slack_id):
    return any(m['slack_id'] == slack_id for m in load_hq()['members'])


def add_member(slack_id, added_by):
    def change(state):
        if not any(m['slack_id'] == slack_id for m in state['members']):
            state['members'].append({'slack_id': slack_id, 'added_by': added_by, 'added_at': iso(utcnow())})
        return state
    return update_hq(change)


def remove_member(slack_id):
    def change(state):
        state['members'] = [m for m in state['members'] if m['slack_id'] != slack_id]
        return state
    return update_hq(change)


def forget_seen(slack_id):
    def change(state):
        state['seen'].pop(slack_id, None)
        return state
    if slack_id in load_hq()['seen']:
        update_hq(change)


def record_seen(slack_id):
    def change(state):
        last = parse_time(state['seen'].get(slack_id))
        if last is None or (utcnow() - last).total_seconds() > SEEN_REFRESH_SECONDS:
            state['seen'][slack_id] = iso(utcnow())
        return state
    return update_hq(change)


def sponsor_options(exclude, admin_ids):
    state = load_hq()
    options = {}
    for source, ids in (('hq_email', state['seen']), ('hq_list', [m['slack_id'] for m in state['members']]), ('admin', admin_ids)):
        for slack_id in ids:
            options[slack_id] = source
    options.pop(exclude, None)
    return [{'slack_id': k, 'source': v} for k, v in sorted(options.items())]


def hq_fresh(hq_at, now_seconds):
    return isinstance(hq_at, (int, float)) and 0 <= now_seconds - hq_at <= HQ_FRESH_SECONDS
