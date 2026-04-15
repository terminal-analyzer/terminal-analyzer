import unittest
import json
import time
import subprocess
import os
import urllib.request
import urllib.error

SERVER_URL = "http://localhost:8642/api"

class ApiResponse:
    def __init__(self, response):
        self.status_code = response.getcode()
        self.data = response.read()
    def json(self):
        return json.loads(self.data.decode('utf-8'))

def request(url, method='GET', data=None):
    req = urllib.request.Request(url, method=method)
    if data:
        req.add_header('Content-Type', 'application/json')
        req.data = json.dumps(data).encode('utf-8')
    try:
        with urllib.request.urlopen(req) as response:
            return ApiResponse(response)
    except urllib.error.HTTPError as e:
        return ApiResponse(e)

class TestSessionAPI(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        try:
            request(f"{SERVER_URL}/terminals")
        except Exception:
            print("Server not running, starting it...")
            root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
            cls.server_proc = subprocess.Popen(
                ["python3", "lib/server.py", "--port", "8642"],
                cwd=root_dir
            )
            time.sleep(1)

    @classmethod
    def tearDownClass(cls):
        if hasattr(cls, 'server_proc'):
            cls.server_proc.terminate()

    def test_crud_session(self):
        # 1. Create
        payload = {
            "name": "Integration Test Session",
            "sources": [{"terminal_id": "term1", "label": "Main"}]
        }
        res = request(f"{SERVER_URL}/sessions", method='POST', data=payload)
        self.assertEqual(res.status_code, 201)
        data = res.json()
        self.assertIn('id', data)
        session_id = data['id']

        # 2. List
        res = request(f"{SERVER_URL}/sessions")
        self.assertEqual(res.status_code, 200)
        sessions = res.json()['sessions']
        self.assertTrue(any(s['id'] == session_id for s in sessions))

        # 3. Update (PUT)
        payload['name'] = "Updated Session Name"
        res = request(f"{SERVER_URL}/sessions/{session_id}", method='PUT', data=payload)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()['name'], "Updated Session Name")

        # 4. Verify Update
        res = request(f"{SERVER_URL}/sessions")
        sessions = res.json()['sessions']
        updated = next(s for s in sessions if s['id'] == session_id)
        self.assertEqual(updated['name'], "Updated Session Name")

        # 5. Delete
        res = request(f"{SERVER_URL}/sessions/{session_id}", method='DELETE')
        self.assertEqual(res.status_code, 204)

        # 6. Verify Delete
        res = request(f"{SERVER_URL}/sessions")
        sessions = res.json()['sessions']
        self.assertFalse(any(s['id'] == session_id for s in sessions))

if __name__ == '__main__':
    unittest.main()
