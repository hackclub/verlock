"""Run: uv run python -m unittest tests.test_access -v (from the repo root)."""
import base64
from types import SimpleNamespace
import json
import os
import sys
import tempfile
import time
import unittest
from pathlib import Path
from threading import Thread
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parent.parent
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))
os.environ['APP_SECRET'] = 'test-secret'
for var in ('BLOB_STORE_ID', 'BLOB_READ_WRITE_TOKEN', 'SLACK_BOT_TOKEN', 'VERCEL', 'BASE_URL'):
    os.environ.pop(var, None)

import itsdangerous
from fastapi.testclient import TestClient
import access_control
import access_requests
import hq
import main
import state_store
import ysws_programs
from access_control import iso, utcnow
from datetime import timedelta

ADMIN, MEMBER, REQ, SPON, HQER, OTHER = 'UADMIN01', 'UMEMBER1', 'UREQUEST1', 'USPONSOR1', 'UHQLIST01', 'UOTHER001'
JSON = {'Content-Type': 'application/json'}


def cookie(data):
    raw = base64.b64encode(json.dumps(data).encode())
    return itsdangerous.TimestampSigner('test-secret').sign(raw).decode()


def client(**session):
    c = TestClient(main.app, follow_redirects=False)
    c.cookies.set('session', cookie(session), domain='testserver.local')
    return c


def guest(slack_id, **extra):
    return client(guest={'slack_id': slack_id, 'name': slack_id, 'email': slack_id + '@example.com', **extra})


def user(slack_id, **extra):
    return client(user={'slack_id': slack_id, 'name': slack_id, **extra})


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        patch.object(state_store, 'ROOT', Path(self.tmp.name)).start()
        self.addCleanup(patch.stopall)
        self.addCleanup(self.tmp.cleanup)
        state_store.save_state('access.json', [
            {'slack_id': ADMIN, 'role': 'admin'}, {'slack_id': MEMBER, 'role': 'member'},
            {'slack_id': SPON, 'role': 'member'}])
        patch.object(main, 'fetch_names', AsyncMock(return_value=['Alpha', 'Sample YSWS', 'Okay'])).start()

    def make(self, who=REQ, sponsor=SPON, program='Sample YSWS', c=None):
        r = (c or guest(who)).post('/api/v1/access/requests', json={'program': program, 'sponsor': sponsor}, headers=JSON)
        self.assertEqual(r.status_code, 201, r.text)
        return r.json()

    def decide(self, c, rid, **body):
        return c.post(f'/api/v1/access/requests/{rid}/decision', json={'decision': 'approve', **body}, headers=JSON)


class Pure(Base):
    def test_role_for_expiry(self):
        past, future = iso(utcnow() - timedelta(days=1)), iso(utcnow() + timedelta(days=1))
        state_store.save_state('access.json', [
            {'slack_id': 'UOLD', 'role': 'member', 'expires_at': past},
            {'slack_id': 'UNEW', 'role': 'member', 'expires_at': future},
            {'slack_id': 'UADM', 'role': 'admin', 'expires_at': past}])
        self.assertIsNone(access_control.role_for('UOLD'))
        self.assertEqual(access_control.role_for('UNEW'), 'member')
        self.assertEqual(access_control.role_for('UADM'), 'admin')

    def test_hq_email(self):
        ok = lambda e, v=True: hq.is_hq_email(e, v)
        self.assertTrue(ok('a@hackclub.com'))
        self.assertTrue(ok('  A.B@HackClub.COM '))
        for bad in ('x@hackclub.com.evil', 'x@sub.hackclub.com', 'x@evilhackclub.com', 'a@b@hackclub.com',
                    '@hackclub.com', 'x@hackclub.org', 'a b@hackclub.com', None, 5):
            self.assertFalse(ok(bad), bad)
        self.assertFalse(ok('a@hackclub.com', False))
        self.assertFalse(ok('a@hackclub.com', None))
        self.assertFalse(ok('a@hackclub.com', 'true'))

    def test_safe_next(self):
        good = ['/', '/admin', '/request-access', '/approve/req_0123456789abcdef']
        for g in good:
            self.assertEqual(main.safe_next(g), g)
        for bad in ('//evil.com', 'https://evil.com', '/\\evil.com', '/approve/req_xyz', '/approve/req_0123456789abcdef/x',
                    '/%2f/evil.com', '/admin?x=1', '/other', '', None, '/approve/req_0123456789ABCDEF', '/admin\n'):
            self.assertEqual(main.safe_next(bad), '/', bad)

    def test_grant_rules(self):
        now = utcnow()
        people = [{'slack_id': 'A', 'role': 'admin'}, {'slack_id': 'M', 'role': 'member', 'expires_at': iso(now + timedelta(days=10))},
                  {'slack_id': 'N', 'role': 'member'}]
        self.assertEqual(access_control.grant_access(people, 'A', 20, 'request', 'S')[0], people)
        out, exp = access_control.grant_access(people, 'M', 20, 'request', 'S', request_id='r1')
        self.assertGreater(access_control.parse_time(exp), now + timedelta(days=29))
        again, exp2 = access_control.grant_access(out, 'M', 20, 'request', 'S', request_id='r1')
        self.assertEqual((again, exp2), (out, exp))
        self.assertEqual(access_control.grant_access(people, 'N', 20, 'request', 'S')[1], None)
        fresh, exp3 = access_control.grant_access(people, 'NEW', 7, 'request', 'S')
        self.assertTrue(exp3)
        self.assertEqual(access_control.grant_access(people, 'M', None, 'hq', None)[0], people)

    def test_programs_parse(self):
        rows = [{'fields': {'Name': 'Bb', 'Unweighted–Total': 5}}, {'fields': {'Name': 'Aa', 'Unweighted–Total': 5}},
                {'fields': {'Name': 'Cc', 'Unweighted–Total': 50}}, {'fields': {'Name': 'Bb'}}, {'fields': {}}, 'x', {'fields': {'Name': 'Z' * 90}}]
        self.assertEqual(ysws_programs.parse_names(rows), ['Cc', 'Aa', 'Bb'])
        self.assertEqual(ysws_programs.parse_names(None), [])
        self.assertEqual(len(ysws_programs.parse_names([{'fields': {'Name': f'P{i:04}'}} for i in range(900)])), 500)

    def test_slack_clean(self):
        import slack_notify
        out = slack_notify.clean('<!channel> @here & <b>', 100)
        self.assertNotIn('<', out)
        self.assertNotIn('@here', out)
        self.assertEqual(slack_notify.clean('x' * 500, 10), 'x' * 10)
        import asyncio
        self.assertEqual(asyncio.run(slack_notify.send_dm('U1', 'hi')), {'ok': False, 'error': 'not configured'})


class People(Base):
    def test_admin_expiry_rules(self):
        c = user(ADMIN)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{ADMIN}', json={'expires_at': iso(utcnow())}, headers=JSON).status_code, 400)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{ADMIN}', json={'extend_days': 5}, headers=JSON).status_code, 400)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{MEMBER}', json={'extend_days': 5}, headers=JSON).status_code, 400)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{MEMBER}', json={'expires_at': iso(utcnow() + timedelta(days=3))}, headers=JSON).status_code, 200)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{MEMBER}', json={'extend_days': 20}, headers=JSON).status_code, 200)
        exp = access_control.get_person(MEMBER)['expires_at']
        self.assertGreater(access_control.parse_time(exp), utcnow() + timedelta(days=22))
        self.assertEqual(c.patch(f'/api/v1/admin/users/{MEMBER}', json={'role': 'admin'}, headers=JSON).status_code, 200)
        self.assertNotIn('expires_at', access_control.get_person(MEMBER))
        self.assertEqual(c.patch(f'/api/v1/admin/users/{MEMBER}', json={'role': 'member', 'extend_days': 2}, headers=JSON).status_code, 400)

    def test_last_admin_and_readd_expired(self):
        c = user(ADMIN)
        self.assertEqual(c.patch(f'/api/v1/admin/users/{ADMIN}', json={'role': 'member'}, headers=JSON).status_code, 409)
        self.assertEqual(c.delete(f'/api/v1/admin/users/{ADMIN}').status_code, 409)
        c.patch(f'/api/v1/admin/users/{MEMBER}', json={'expires_at': iso(utcnow() - timedelta(days=1))}, headers=JSON)
        rows = {r['slack_id']: r for r in c.get('/api/v1/admin/users').json()}
        self.assertTrue(rows[MEMBER]['expired'])
        self.assertEqual(c.post('/api/v1/admin/users', json={'slack_id': MEMBER, 'days': 7}, headers=JSON).status_code, 201)
        self.assertFalse({r['slack_id']: r for r in c.get('/api/v1/admin/users').json()}[MEMBER]['expired'])
        self.assertEqual(c.post('/api/v1/admin/users', json={'slack_id': MEMBER}, headers=JSON).status_code, 409)

    def test_guest_and_member_blocked(self):
        g = guest(REQ)
        for path in ('/api/v1/me', '/api/v1/admin/users', '/api/v1/admin/requests', '/api/v1/admin/hq', '/api/v1/getSession?repo_url=x'):
            self.assertIn(g.get(path).status_code, (401, 403), path)
        for path in ('/api/v1/me', '/api/v1/getSession?repo_url=x'):
            self.assertEqual(g.get(path).status_code, 401, path)
        self.assertEqual(user(MEMBER).get('/api/v1/admin/requests').status_code, 403)
        self.assertEqual(user(MEMBER).get('/api/v1/admin/hq').status_code, 403)
        self.assertEqual(TestClient(main.app).get('/api/v1/access/me').status_code, 401)


class Flow(Base):
    def test_program_must_be_listed(self):
        c = guest(REQ)
        r = c.post('/api/v1/access/requests', json={'program': 'Made Up Program', 'sponsor': SPON}, headers=JSON)
        self.assertEqual(r.status_code, 400)
        self.assertEqual(self.make(program='  sample   ysws ')['program'], 'Sample YSWS')

    def test_program_list_unavailable(self):
        patch.object(main, 'fetch_names', AsyncMock(return_value=[])).start()
        r = guest(REQ).post('/api/v1/access/requests', json={'program': 'Sample YSWS', 'sponsor': SPON}, headers=JSON)
        self.assertEqual(r.status_code, 503)

    def test_create_rules(self):
        c = guest(REQ)
        self.assertEqual(c.post('/api/v1/access/requests', json={'program': 'X', 'sponsor': SPON}, headers=JSON).status_code, 400)
        self.assertEqual(c.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': REQ}, headers=JSON).status_code, 400)
        self.assertEqual(c.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': 'bad'}, headers=JSON).status_code, 400)
        self.assertEqual(c.post('/api/v1/access/requests', data='{}', headers={'Content-Type': 'text/plain'}).status_code, 415)
        self.assertEqual(c.post('/api/v1/access/requests', data='program=Okay', headers={'Content-Type': 'application/x-www-form-urlencoded'}).status_code, 415)
        r = self.make()
        self.assertEqual(r['status'], 'pending')
        self.assertNotIn('slack', r)
        self.assertTrue(r['approve_url'].endswith('/approve/' + r['id']))
        self.assertEqual(c.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON).status_code, 409)
        self.assertEqual(user(ADMIN).post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON).status_code, 409)
        self.assertEqual(user(MEMBER).post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON).status_code, 409)
        me = c.get('/api/v1/access/me').json()
        self.assertEqual((me['role'], me['can_request'], me['request']['id']), (None, False, r['id']))
        self.assertEqual(c.get('/api/v1/access/me').headers['cache-control'], 'no-store')

    def test_decision_matrix(self):
        r = self.make()
        rid = r['id']
        self.assertEqual(self.decide(guest(OTHER), rid).status_code, 403)
        self.assertEqual(guest(OTHER).get(f'/api/v1/access/requests/{rid}').status_code, 403)
        self.assertEqual(self.decide(guest(REQ), rid).status_code, 403)
        self.assertEqual(self.decide(user(MEMBER), rid).status_code, 403)
        sponsor_plain = user(SPON)
        self.assertEqual(self.decide(sponsor_plain, rid).status_code, 403)
        v = sponsor_plain.get(f'/api/v1/access/requests/{rid}').json()
        self.assertEqual(set(v) - {'viewer'}, {'id', 'status', 'expired'})
        self.assertFalse(v['viewer']['can_decide'])
        stale = user(SPON, hq_email=True, hq_at=int(time.time()) - 3600)
        r401 = self.decide(stale, rid)
        self.assertEqual(r401.status_code, 401)
        self.assertEqual(r401.json()['reauth_url'], f'/login?next=/approve/{rid}')
        self.assertEqual(stale.get(f'/api/v1/access/requests/{rid}').json()['viewer']['reauth_url'], f'/login?next=/approve/{rid}')
        fresh = user(SPON, hq_email=True, hq_at=int(time.time()) - 60)
        self.assertTrue(fresh.get(f'/api/v1/access/requests/{rid}').json()['viewer']['can_decide'])
        self.assertEqual(self.decide(fresh, rid, days=15).status_code, 400)
        ok = self.decide(fresh, rid, days=30)
        self.assertEqual(ok.status_code, 200, ok.text)
        body = ok.json()
        self.assertEqual((body['status'], body['decided_by_source'], body['granted']), ('approved', 'sponsor', True))
        self.assertEqual(access_control.role_for(REQ), 'member')
        person = access_control.get_person(REQ)
        self.assertEqual((person['granted_via'], person['request_id'], person['program']), ('request', rid, 'Sample YSWS'))
        self.assertEqual(self.decide(fresh, rid).status_code, 409)
        self.assertEqual(guest(REQ).get(f'/api/v1/access/requests/{rid}').json()['status'], 'approved')

    def test_hq_list_live_and_admin(self):
        rid = self.make()['id']
        self.assertEqual(user(ADMIN).post('/api/v1/admin/hq', json={'slack_id': SPON}, headers=JSON).status_code, 201)
        resp = self.decide(user(SPON), rid)
        self.assertEqual((resp.status_code, resp.json()['decided_by_source']), (200, 'sponsor'))
        rid2 = self.make(who=OTHER, sponsor=HQER)['id']
        self.assertEqual(self.decide(user(ADMIN), rid2, days=500).json()['grant_days'], 500)
        self.assertEqual(user(ADMIN).post(f'/api/v1/admin/requests/{rid2}/decision', json={'decision': 'approve'}, headers=JSON).status_code, 409)

    def test_admin_cannot_decide_own_and_removed_hq(self):
        state_store.save_state('access.json', [{'slack_id': ADMIN, 'role': 'admin'}, {'slack_id': 'UADMIN02', 'role': 'admin'}])
        c2 = user('UADMIN02')
        resp = c2.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON)
        self.assertEqual(resp.status_code, 409)
        state_store.save_state('access.json', [{'slack_id': ADMIN, 'role': 'admin'}, {'slack_id': 'UADMIN02', 'role': 'member', 'expires_at': iso(utcnow() - timedelta(days=1))}])
        rid = c2.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON).json()['id']
        state_store.save_state('access.json', [{'slack_id': 'UADMIN02', 'role': 'admin'}, {'slack_id': ADMIN, 'role': 'admin'}])
        self.assertEqual(self.decide(c2, rid).status_code, 403)
        self.assertEqual(c2.post(f'/api/v1/admin/requests/{rid}/decision', json={'decision': 'approve'}, headers=JSON).status_code, 403)
        hq.add_member(SPON, ADMIN)
        hq.remove_member(SPON)
        self.assertEqual(self.decide(user(SPON), rid).status_code, 403)

    def test_reject_cooldown_and_bypass(self):
        c = guest(REQ)
        rid = self.make()['id']
        resp = user(ADMIN).post(f'/api/v1/admin/requests/{rid}/decision', json={'decision': 'reject', 'reason': 'no'}, headers=JSON)
        self.assertEqual(resp.json()['status'], 'rejected')
        again = c.post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON)
        self.assertEqual(again.status_code, 429)
        me = c.get('/api/v1/access/me').json()
        self.assertTrue(me['cooldown_until'])
        self.assertFalse(me['can_request'])

    def test_timeout_lazy_and_409(self):
        r = self.make()
        reqs = state_store.load_state('requests.json', [])
        reqs[0]['timeout_at'] = iso(utcnow() - timedelta(seconds=5))
        state_store.save_state('requests.json', reqs)
        resp = self.decide(user(ADMIN), r['id'])
        self.assertEqual(resp.status_code, 409)
        self.assertEqual(state_store.load_state('requests.json', [])[0]['status'], 'expired')
        self.assertTrue(guest(REQ).post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': SPON}, headers=JSON).status_code == 201)

    def test_cancel_resend_reassign(self):
        c = guest(REQ)
        rid = self.make()['id']
        self.assertEqual(guest(OTHER).post(f'/api/v1/access/requests/{rid}/cancel', json={}, headers=JSON).status_code, 403)
        self.assertEqual(c.post(f'/api/v1/access/requests/{rid}/resend', json={}, headers=JSON).status_code, 200)
        self.assertEqual(c.post(f'/api/v1/access/requests/{rid}/resend', json={}, headers=JSON).status_code, 429)
        self.assertEqual(user(ADMIN).post(f'/api/v1/access/requests/{rid}/resend', json={}, headers=JSON).status_code, 200)
        a = user(ADMIN)
        self.assertEqual(a.patch(f'/api/v1/admin/requests/{rid}', json={'sponsor': REQ}, headers=JSON).status_code, 400)
        self.assertEqual(a.patch(f'/api/v1/admin/requests/{rid}', json={'sponsor': HQER}, headers=JSON).json()['sponsor'], HQER)
        self.assertEqual(c.post(f'/api/v1/access/requests/{rid}/cancel', json={}, headers=JSON).json()['status'], 'cancelled')
        self.assertEqual(c.post(f'/api/v1/access/requests/{rid}/cancel', json={}, headers=JSON).status_code, 409)
        rows = a.get('/api/v1/admin/requests?status=cancelled').json()['requests']
        self.assertEqual(len(rows), 1)
        self.assertEqual(a.get('/api/v1/admin/requests?status=bogus').status_code, 400)

    def test_renewal_extends(self):
        exp = iso(utcnow() + timedelta(days=3))
        state_store.save_state('access.json', [{'slack_id': ADMIN, 'role': 'admin'}, {'slack_id': REQ, 'role': 'member', 'expires_at': exp}])
        r = self.make()
        self.assertTrue(r['renewal'])
        self.decide(user(ADMIN), r['id'], days=7)
        new = access_control.parse_time(access_control.get_person(REQ)['expires_at'])
        self.assertGreater(new, access_control.parse_time(exp) + timedelta(days=6))

    def test_concurrent_decisions_single_winner(self):
        rid = self.make()['id']
        results = []
        def go():
            results.append(self.decide(user(ADMIN), rid).status_code)
        threads = [Thread(target=go) for _ in range(6)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(results), [200] + [409] * 5)
        self.assertEqual(sum(p['slack_id'] == REQ for p in access_control.load_access()), 1)

    def test_concurrent_updates_do_not_lose_writes(self):
        def add(i):
            access_control.update_access(lambda people: people + [{'slack_id': f'UCONC{i:03}', 'role': 'member'}])
        threads = [Thread(target=add, args=(i,)) for i in range(20)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sum(p['slack_id'].startswith('UCONC') for p in access_control.load_access()), 20)

    def test_reconcile_after_failed_grant(self):
        rid = self.make()['id']
        with patch.object(access_requests, 'finish_grant', side_effect=RuntimeError('boom')):
            with self.assertRaises(Exception):
                self.decide(user(ADMIN), rid)
        stored = state_store.load_state('requests.json', [])[0]
        self.assertEqual((stored['status'], stored['granted']), ('approved', False))
        self.assertIsNone(access_control.role_for(REQ))
        me = guest(REQ).get('/api/v1/access/me').json()
        self.assertEqual(me['role'], 'member')
        self.assertTrue(me['request']['granted'])

    def test_programs_and_admin_sponsors(self):
        hq.add_member(HQER, ADMIN)
        hq.record_seen('USEEN0001')
        r = guest(REQ).get('/api/v1/access/programs')
        data = r.json()
        self.assertEqual((data['programs'], data['default_days'], data['durations']), (['Alpha', 'Sample YSWS', 'Okay'], 20, [7, 14, 20, 30, 60, 90]))
        self.assertNotIn('sponsors', data)
        self.assertEqual(guest(REQ).get('/api/v1/access/sponsors').status_code, 404)
        self.assertEqual(guest(REQ).get('/api/v1/admin/sponsors').status_code, 403)
        self.assertEqual(user(MEMBER).get('/api/v1/admin/sponsors').status_code, 403)
        got = {s['slack_id']: s['source'] for s in user(ADMIN).get('/api/v1/admin/sponsors').json()['sponsors']}
        self.assertEqual(got, {ADMIN: 'admin', HQER: 'hq_list', 'USEEN0001': 'hq_email'})

    def test_no_approver_ids_for_non_admins(self):
        hq.add_member(HQER, ADMIN)
        hq.record_seen('USEEN0001')
        c = guest(REQ)
        rid = self.make(sponsor=HQER)['id']
        bodies = [c.get('/api/v1/access/programs').text, c.get('/api/v1/access/me').text,
                  c.get(f'/api/v1/access/requests/{rid}').text]
        for body in bodies:
            for approver in (ADMIN, 'USEEN0001'):
                self.assertNotIn(approver, body)
        self.assertNotIn('"slack"', bodies[1] + bodies[2])

    def test_sponsor_input_normalised(self):
        r = guest(REQ).post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': '  uhqlist01 '}, headers=JSON)
        self.assertEqual(r.status_code, 201, r.text)
        rows = user(ADMIN).get('/api/v1/admin/requests').json()['requests']
        self.assertEqual(rows[0]['sponsor'], 'UHQLIST01')
        self.assertEqual(guest(OTHER).post('/api/v1/access/requests', json={'program': 'Okay', 'sponsor': ' ' + OTHER.lower()}, headers=JSON).status_code, 400)

    def test_no_oracle_and_dm_rule(self):
        hq.add_member(HQER, ADMIN)
        send = AsyncMock(return_value={'ok': True, 'error': None})
        with patch.object(access_requests.slack_notify, 'send_dm', send):
            a = self.make(who=REQ, sponsor=HQER)
            b = self.make(who=OTHER, sponsor='UNOTHQ001')
        self.assertEqual([c.args[0] for c in send.await_args_list], [HQER])

        def norm(x):
            x = dict(x)
            for k in ('id', 'created_at', 'timeout_at', 'sponsor', 'requester'):
                x.pop(k)
            x['approve_url'] = x['approve_url'].rsplit('/', 1)[0]
            return x
        self.assertEqual(norm(a), norm(b))
        rows = {r['id']: r for r in user(ADMIN).get('/api/v1/admin/requests').json()['requests']}
        self.assertTrue(rows[a['id']]['slack']['sponsor_dm']['ok'])
        self.assertEqual(rows[b['id']]['slack']['sponsor_dm'], {'ok': False, 'error': None, 'skipped': True})

    def test_dm_for_seen_and_admin_sponsors(self):
        hq.record_seen('USEEN0001')
        send = AsyncMock(return_value={'ok': True, 'error': None})
        with patch.object(access_requests.slack_notify, 'send_dm', send):
            self.make(who=REQ, sponsor='USEEN0001')
            self.make(who=OTHER, sponsor=ADMIN)
        self.assertEqual([c.args[0] for c in send.await_args_list], ['USEEN0001', ADMIN])

    def test_resend_and_reassign_follow_rule(self):
        send = AsyncMock(return_value={'ok': True, 'error': None})
        with patch.object(access_requests.slack_notify, 'send_dm', send):
            rid = self.make(sponsor='UNOTHQ001')['id']
            a = user(ADMIN)
            resp = a.post(f'/api/v1/access/requests/{rid}/resend', json={}, headers=JSON)
            self.assertEqual(resp.status_code, 200)
            self.assertTrue(resp.json()['slack']['sponsor_dm']['skipped'])
            self.assertEqual(send.await_count, 0)
            hq.add_member('UNOTHQ001', ADMIN)
            resp = a.post(f'/api/v1/access/requests/{rid}/resend', json={}, headers=JSON)
            self.assertTrue(resp.json()['slack']['sponsor_dm']['ok'])
            self.assertEqual([c.args[0] for c in send.await_args_list], ['UNOTHQ001'])
            rid2 = self.make(who=OTHER, sponsor='UNOTHQ001')['id']
            resp = guest(OTHER).post(f'/api/v1/access/requests/{rid2}/resend', json={}, headers=JSON)
            self.assertNotIn('slack', resp.json())
            resp = a.patch(f'/api/v1/admin/requests/{rid}', json={'sponsor': 'UPLAIN001'}, headers=JSON)
            self.assertTrue(resp.json()['slack']['sponsor_dm']['skipped'])
            self.assertEqual(send.await_count, 3)


class Auth(Base):
    def callback(self, info, session=None):
        c = client(**(session or {}))
        with patch.object(main.oauth.hackclub, 'authorize_access_token', AsyncMock(return_value={'userinfo': info})):
            r = c.get('/auth')
        return c, r

    def session_of(self, c):
        raw = c.cookies.get('session')
        if raw is None:
            return {}
        return json.loads(base64.b64decode(itsdangerous.TimestampSigner('test-secret').unsign(raw).decode()))

    def test_guest_login(self):
        c, r = self.callback({'slack_id': 'UNEWBIE1', 'name': 'N', 'email': 'n@example.com', 'email_verified': True})
        self.assertEqual((r.status_code, r.headers['location']), (307, '/request-access'))
        s = self.session_of(c)
        self.assertNotIn('user', s)
        self.assertFalse(s['guest']['hq_email'])
        self.assertEqual(c.get('/api/v1/me').status_code, 401)

    @unittest.skipIf('AUTH_SCOPES' in os.environ, 'scope overridden')
    def test_default_scope_requests_email(self):
        self.assertEqual(main.oauth.hackclub.client_kwargs['scope'], 'openid slack_id email')

    def test_guest_next_and_bad_next(self):
        c, r = self.callback({'slack_id': 'UNEWBIE1'}, {'next': '/approve/req_0123456789abcdef'})
        self.assertEqual(r.headers['location'], '/approve/req_0123456789abcdef')
        c, r = self.callback({'slack_id': 'UNEWBIE1'}, {'next': '//evil.com'})
        self.assertEqual(r.headers['location'], '/request-access')

    def test_hq_email_auto_member(self):
        c, r = self.callback({'slack_id': 'UHQMAIL1', 'name': 'H', 'email': 'h@hackclub.com', 'email_verified': True})
        self.assertEqual(r.headers['location'], '/')
        s = self.session_of(c)
        self.assertEqual((s['user']['role'], s['user']['hq_email']), ('member', True))
        row = access_control.get_person('UHQMAIL1')
        self.assertEqual((row['granted_via'], row.get('expires_at')), ('hq', None))
        self.assertIn('UHQMAIL1', hq.load_hq()['seen'])
        self.callback({'slack_id': 'UHQMAIL1', 'email': 'h@hackclub.com', 'email_verified': True})
        self.assertEqual(sum(p['slack_id'] == 'UHQMAIL1' for p in access_control.load_access()), 1)

    def test_hq_grant_revoked_when_no_longer_hq(self):
        self.callback({'slack_id': 'UHQMAIL1', 'email': 'h@hackclub.com', 'email_verified': True})
        c, r = self.callback({'slack_id': 'UHQMAIL1', 'email': 'h@example.com', 'email_verified': True})
        self.assertEqual(r.headers['location'], '/request-access')
        self.assertIsNone(access_control.get_person('UHQMAIL1'))
        self.assertNotIn('UHQMAIL1', hq.load_hq()['seen'])

    def test_removing_hq_member_revokes_only_hq_grant(self):
        hq.add_member('UHQLIST2', ADMIN)
        hq.add_member('UHQLIST3', ADMIN)
        self.callback({'slack_id': 'UHQLIST2'})
        access_control.update_access(lambda people: access_control.grant_access(people, 'UHQLIST3', 20, 'request', ADMIN, 'req_0123456789abcdef')[0])
        a = user(ADMIN)
        for slack_id in ('UHQLIST2', 'UHQLIST3'):
            self.assertEqual(a.delete(f'/api/v1/admin/hq/{slack_id}').status_code, 200)
        self.assertIsNone(access_control.get_person('UHQLIST2'))
        self.assertEqual(access_control.get_person('UHQLIST3')['granted_via'], 'request')

    def test_dm_links_use_production_url_on_vercel(self):
        request = SimpleNamespace(base_url='https://evil.example/')
        with patch.dict(os.environ, {'VERCEL': '1'}):
            os.environ.pop('BASE_URL', None)
            self.assertEqual(main.base_url_for(request), 'https://verlock.hackclub.dev')
        with patch.dict(os.environ, {'BASE_URL': 'https://example.org/'}):
            self.assertEqual(main.base_url_for(request), 'https://example.org')

    def test_unverified_or_lookalike_not_hq(self):
        for info in ({'slack_id': 'UFAKE001', 'email': 'h@hackclub.com'}, {'slack_id': 'UFAKE001', 'email': 'h@hackclub.com.evil', 'email_verified': True},
                     {'slack_id': 'UFAKE001', 'email': 'h@hackclub.com', 'email_verified': False}):
            c, r = self.callback(info)
            self.assertEqual(r.headers['location'], '/request-access')
            self.assertIsNone(access_control.get_person('UFAKE001'))

    def test_hq_list_member_and_admin_unchanged(self):
        hq.add_member('UHQLIST2', ADMIN)
        c, r = self.callback({'slack_id': 'UHQLIST2'})
        self.assertEqual(r.headers['location'], '/')
        c, r = self.callback({'slack_id': ADMIN, 'email': 'a@hackclub.com', 'email_verified': True})
        self.assertEqual(access_control.role_for(ADMIN), 'admin')
        self.assertNotIn('granted_via', access_control.get_person(ADMIN))

    def test_expired_hq_member_replaced_and_expired_regular_is_guest(self):
        state_store.save_state('access.json', [{'slack_id': ADMIN, 'role': 'admin'},
                                               {'slack_id': 'UEXPIRED', 'role': 'member', 'expires_at': iso(utcnow() - timedelta(days=1))}])
        c, r = self.callback({'slack_id': 'UEXPIRED'})
        self.assertEqual(r.headers['location'], '/request-access')
        c, r = self.callback({'slack_id': 'UEXPIRED', 'email': 'e@hackclub.com', 'email_verified': True})
        self.assertEqual(r.headers['location'], '/')

    def test_login_next_and_logout(self):
        with patch.object(main, 'HC_CLIENT_ID', 'x'), patch.object(main, 'HC_CLIENT_SECRET', 'y'), \
                patch.object(main.oauth.hackclub, 'authorize_redirect', AsyncMock(return_value=main.RedirectResponse('/x'))):
            c = TestClient(main.app, follow_redirects=False)
            c.get('/login?next=//evil.com')
            self.assertEqual(self.session_of(c)['next'], '/')
            c.get('/login?next=/admin')
            self.assertEqual(self.session_of(c)['next'], '/admin')
        c = client(user={'slack_id': MEMBER}, guest={'slack_id': REQ}, next='/admin')
        c.get('/logout')
        self.assertEqual(self.session_of(c), {})

    def test_pages(self):
        c = TestClient(main.app, follow_redirects=False)
        r = c.get('/request-access')
        self.assertEqual((r.status_code, r.headers['location']), (307, '/login?next=/request-access'))
        r = c.get('/approve/req_0123456789abcdef')
        self.assertEqual(r.headers['location'], '/login?next=/approve/req_0123456789abcdef')
        self.assertEqual(c.get('/approve/nope').status_code, 404)
        self.assertEqual(r.headers['cache-control'], 'no-store')


if __name__ == '__main__':
    unittest.main()
