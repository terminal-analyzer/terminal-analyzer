import http.server
import socketserver
import os
import sys
import glob
import json
import time
import argparse
import urllib.parse
from http.server import HTTPServer, ThreadingHTTPServer, SimpleHTTPRequestHandler

# Add lib/ to path for adapter imports
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from adapters import load_adapter_for_terminal, get_adapter

PORT = 8642
DATA_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# In-memory registry of virtual terminals from watched_dirs config.
# Keys are synthetic terminal IDs; values are dicts with meta + adapter_type/config.
WATCHED_TERMINALS: dict = {}

class AnalyzerHandler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        parsed_path = urllib.parse.urlparse(self.path)
        path = parsed_path.path
        query = urllib.parse.parse_qs(parsed_path.query)
        
        response_data = None

        # API Enpoints
        if path.startswith('/api/'):
            self.send_response(200)
            self.send_header('Content-type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            
            response_data = {}
            
            if path == '/api/terminals':
                terminals = []
                # Scan terminals directory
                terminals_dir = os.path.join(DATA_DIR, 'terminals')
                if os.path.exists(terminals_dir):
                    for entry in os.scandir(terminals_dir):
                        if entry.is_dir():
                            meta_path = os.path.join(entry.path, 'meta.json')
                            if os.path.exists(meta_path):
                                try:
                                    with open(meta_path, 'r') as f:
                                        meta = json.load(f)
                                        # Normalize: use directory name as canonical id
                                        meta['id'] = entry.name
                                        if 'label' not in meta:
                                            meta['label'] = meta.get('name', meta.get('terminal_id', entry.name))
                                        # Check if a "live" terminal is actually still running
                                        if meta.get('status') == 'live' and 'pid' in meta:
                                            pid = meta['pid']
                                            alive = False
                                            try:
                                                os.kill(pid, 0)  # Check if process exists
                                                # PID exists — verify it's the right process by checking start time
                                                # If the system rebooted, the PID likely belongs to a different process
                                                boot_check = os.path.exists(f'/proc/{pid}/stat')
                                                if boot_check:
                                                    with open(f'/proc/{pid}/stat') as sf:
                                                        stat = sf.read()
                                                    # Start time is field 22 in /proc/pid/stat (in clock ticks since boot)
                                                    # Use a simpler heuristic: check if /proc/pid/environ contains our session ID
                                                    try:
                                                        with open(f'/proc/{pid}/environ', 'rb') as ef:
                                                            env = ef.read()
                                                        if meta['id'].encode() in env:
                                                            alive = True
                                                    except (PermissionError, FileNotFoundError):
                                                        # Can't read environ — fall back to just trusting PID exists
                                                        alive = True
                                            except (ProcessLookupError, PermissionError):
                                                alive = False
                                            if not alive:
                                                meta['status'] = 'completed'
                                                meta['ended'] = meta.get('started', int(time.time()))
                                                # Persist the fix so we don't check again
                                                try:
                                                    with open(meta_path, 'w') as wf:
                                                        json.dump(meta, wf, indent=2)
                                                except:
                                                    pass
                                        # Count commands
                                        cmd_count = len(glob.glob(os.path.join(entry.path, '*.json'))) - 1 # -1 for meta.json
                                        meta['command_count'] = max(0, cmd_count)
                                        terminals.append(meta)
                                except:
                                    pass

                # Merge in virtual terminals from watched_dirs
                for wt_id, wt in WATCHED_TERMINALS.items():
                    try:
                        # Inject terminal ID into config so adapter knows its identity
                        cfg = wt.get('adapter_config', {}).copy()
                        cfg['terminal_id'] = wt_id
                        adapter = get_adapter(wt['adapter_type'], wt['path'], cfg)
                        cmd_count = len(adapter.list_commands())
                    except Exception:
                        cmd_count = 0
                    terminals.append({
                        'id': wt_id,
                        'label': wt.get('label', os.path.basename(wt['path'])),
                        'adapter_type': wt['adapter_type'],
                        'command_count': cmd_count,
                        'watched': True,
                        'path': wt['path'],
                    })

                response_data = {'terminals': terminals}

            elif path.startswith('/api/terminals/') and '/commands' in path:
                # /api/terminals/{id}/commands
                # /api/terminals/{id}/commands/{cmd_id}
                parts = path.split('/')
                terminal_id = parts[3]

                def _get_adapter_for_terminal(terminal_id):
                    """Return adapter for a terminal ID, checking watched_dirs first."""
                    if terminal_id in WATCHED_TERMINALS:
                        wt = WATCHED_TERMINALS[terminal_id]
                        cfg = wt.get('adapter_config', {}).copy()
                        cfg['terminal_id'] = terminal_id
                        return get_adapter(wt['adapter_type'], wt['path'], cfg)
                    term_dir = os.path.join(DATA_DIR, 'terminals', terminal_id)
                    if os.path.exists(term_dir):
                        return load_adapter_for_terminal(term_dir)
                    return None

                if len(parts) == 5: # List commands
                    adapter = _get_adapter_for_terminal(terminal_id)
                    if adapter:
                        response_data = {'commands': adapter.list_commands()}
                    else:
                        response_data = {'commands': []}

                elif len(parts) == 6: # Get specific command
                    cmd_id = parts[5]
                    adapter = _get_adapter_for_terminal(terminal_id)
                    if adapter:
                        offset = int(query.get('offset', [0])[0])
                        if offset > 0:
                            result = adapter.get_command_tail(cmd_id, offset)
                            response_data = result if result else {'error': 'Command not found'}
                        else:
                            result = adapter.get_command(cmd_id)
                            if result:
                                result['new_offset'] = len(result.get('output_clean', ''))
                                response_data = result
                            else:
                                response_data = {'error': 'Command not found'}
                    else:
                        response_data = {'error': 'Terminal not found'}

            elif path == '/api/sessions':
                sessions = []
                sessions_dir = os.path.join(DATA_DIR, 'sessions')
                if os.path.exists(sessions_dir):
                    for sess_file in glob.glob(os.path.join(sessions_dir, '*.json')):
                        try:
                            with open(sess_file, 'r') as f:
                                sessions.append(json.load(f))
                        except:
                            pass
                response_data = {'sessions': sessions}
            
            # Simple fallback for unimplemented
            self.wfile.write(json.dumps(response_data).encode('utf-8'))
            return

        # Serve static files
        # Map / to index.html
        if path == '/':
            self.path = '/web/index.html'
        elif not path.startswith('/web/'):
            # Security: map everything else to /web/
            self.path = '/web' + path
            
        # Set directory to serve from
        # SimpleHTTPRequestHandler serves relative to CWD.
        # We need to hack this or use directory argument in Python 3.7+
        # But we are launching sserver.py, so we can change directory in main.
        
        return http.server.SimpleHTTPRequestHandler.do_GET(self)

    def do_POST(self):
        if self.path == '/api/sessions':
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            try:
                session_data = json.loads(post_data)
                # Generate ID if not present
                if 'id' not in session_data:
                    session_data['id'] = f"session_{int(time.time()*1000)}"
                
                # Save to file
                sessions_dir = os.path.join(DATA_DIR, 'sessions')
                os.makedirs(sessions_dir, exist_ok=True)
                
                file_path = os.path.join(sessions_dir, f"{session_data['id']}.json")
                with open(file_path, 'w') as f:
                    json.dump(session_data, f, indent=2)
                
                self.send_response(201)
                self.send_header('Content-type', 'application/json')
                self.end_headers()
                self.wfile.write(json.dumps(session_data).encode('utf-8'))
            except Exception as e:
                self.send_error(500, str(e))
        else:
            self.send_error(404)

    def do_PUT(self):
        if self.path.startswith('/api/sessions/'):
            session_id = self.path.split('/')[-1]
            content_length = int(self.headers['Content-Length'])
            post_data = self.rfile.read(content_length)
            try:
                session_data = json.loads(post_data)
                # Ensure ID matches path
                session_data['id'] = session_id
                
                sessions_dir = os.path.join(DATA_DIR, 'sessions')
                file_path = os.path.join(sessions_dir, f"{session_id}.json")
                
                if os.path.exists(file_path):
                     with open(file_path, 'w') as f:
                        json.dump(session_data, f, indent=2)
                     
                     self.send_response(200)
                     self.send_header('Content-type', 'application/json')
                     self.end_headers()
                     self.wfile.write(json.dumps(session_data).encode('utf-8'))
                else:
                    self.send_error(404, "Session not found")
            except Exception as e:
                self.send_error(500, str(e))
        else:
            self.send_error(404)

    def do_DELETE(self):
        if self.path.startswith('/api/sessions/'):
            session_id = self.path.split('/')[-1]
            sessions_dir = os.path.join(DATA_DIR, 'sessions')
            file_path = os.path.join(sessions_dir, f"{session_id}.json")
            
            if os.path.exists(file_path):
                try:
                    os.remove(file_path)
                    self.send_response(204)
                    self.end_headers()
                except Exception as e:
                    self.send_error(500, str(e))
            else:
                self.send_error(404, "Session not found")
        else:
            self.send_error(404)

def _load_watched_terminals(data_dir: str) -> dict:
    """Read watched_dirs from config.json and expand into virtual terminal entries.

    Returns a dict keyed by synthetic terminal ID.
    Entries with '_comment' key are treated as documentation examples and skipped.
    Entries with recursive=True are expanded: each immediate subdirectory becomes
    its own virtual terminal.
    """
    config_path = os.path.join(data_dir, 'config.json')
    result = {}
    if not os.path.exists(config_path):
        return result
    try:
        with open(config_path) as f:
            cfg = json.load(f)
    except Exception as e:
        print(f"Warning: could not read config.json: {e}")
        return result

    for entry in cfg.get('watched_dirs', []):
        # Skip example/documentation entries
        if '_comment' in entry:
            continue
        raw_path = entry.get('path', '')
        watch_path = os.path.expanduser(raw_path)
        if not watch_path or not os.path.isdir(watch_path):
            print(f"Warning: watched_dirs path does not exist or is not a directory: {watch_path!r}")
            continue

        adapter_type = entry.get('adapter_type', 'file_watcher')
        adapter_config = entry.get('adapter_config', {})
        recursive = entry.get('recursive', False)

        if recursive:
            # Each immediate subdirectory becomes its own virtual terminal
            try:
                subdirs = [e for e in os.scandir(watch_path) if e.is_dir()]
            except OSError:
                subdirs = []
            for sub in sorted(subdirs, key=lambda e: e.name):
                wt_id = f"watched_{sub.name}"
                parent_label = entry.get('label', os.path.basename(watch_path))
                result[wt_id] = {
                    'path': sub.path,
                    'label': f"{parent_label} / {sub.name}",
                    'adapter_type': adapter_type,
                    'adapter_config': adapter_config,
                }
        else:
            dir_name = os.path.basename(watch_path)
            wt_id = f"watched_{dir_name}"
            result[wt_id] = {
                'path': watch_path,
                'label': entry.get('label', dir_name),
                'adapter_type': adapter_type,
                'adapter_config': adapter_config,
            }

    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8642)
    parser.add_argument('--data-dir', default=DATA_DIR)
    args = parser.parse_args()

    DATA_DIR = args.data_dir

    # Load watched directories from config and populate the in-memory registry
    WATCHED_TERMINALS = _load_watched_terminals(DATA_DIR)
    if WATCHED_TERMINALS:
        print(f"Watching {len(WATCHED_TERMINALS)} external director{'y' if len(WATCHED_TERMINALS) == 1 else 'ies'}:")
        for wt_id, wt in WATCHED_TERMINALS.items():
            print(f"  [{wt_id}] {wt['label']} -> {wt['path']}")

    os.chdir(DATA_DIR)

    print(f"Serving Terminal Analyzer on http://localhost:{args.port}")
    try:
        server = http.server.ThreadingHTTPServer(('0.0.0.0', args.port), AnalyzerHandler)
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServer stopped.")
