
import os
import sys
import time
import json
import base64
import re
import argparse
import select
from datetime import datetime
from typing import Any, Dict, List, Optional, TextIO

# ANSI escape sequence regex - improved for private mode and CSI
ANSI_ESCAPE = re.compile(r'''
    \x1b      # ESC character
    (?:       # followed by:
        \[    # CSI sequences: ESC [
        [?0-9;]*  # parameter bytes (added ? for private modes)
        [A-Za-z] # final byte
    |
        \]    # OSC sequences: ESC ]
        .*?   # content
        (?:\x07|\x1b\\)  # terminated by BEL or ST
    |
        [()][AB012]  # Character set selection
    |
        [=>]  # Keypad mode
    )
''', re.VERBOSE)

def strip_ansi(text):
    # Remove ANSI escapes
    text = ANSI_ESCAPE.sub('', text)
    # Replay backspace sequences
    result = []
    for char in text:
        if char == '\x08':  # backspace
            if result:
                result.pop()
        elif char == '\r':  # carriage return
            continue
        else:
            result.append(char)
    return ''.join(result)

def clean_command_output(raw_text, command_str):
    """
    Heuristically clean output to remove command echo and trailing prompts.
    """
    clean = strip_ansi(raw_text)
    
    # 1. Strip Leading Echo
    # Some shells echo the command immediately.
    # We look for the exact command string possibly followed by a newline or \r\n
    lines = clean.splitlines(keepends=True)
    if lines:
        first_line = lines[0].strip()
        # If first line EXACTLY matches command or is very close
        if first_line == command_str.strip():
            lines = lines[1:]
        elif first_line.endswith(command_str.strip()):
            lines = lines[1:]
            
    # 2. Strip sudo password prompts
    lines = [l for l in lines if not re.match(r'^\[sudo\] password for \S+:\s*$', l.strip())]

    # 3. Strip Trailing Prompt
    # Trailing prompt usually looks like 'username@host cwd $ '
    # It often doesn't end in a newline.
    if lines:
        last_line = lines[-1]
        # Common prompt patterns: 'something $ ', 'something # ', '> '
        if not last_line.endswith('\n') and re.search(r'[\$#>] \s*$', last_line):
             lines = lines[:-1]

    return "".join(lines).strip()

def generate_filename(cmd, timestamp):
    # Truncate and sanitize command for filename
    name = cmd.strip()
    name = re.sub(r'\s+', '-', name)       # spaces to hyphens
    name = re.sub(r'/', '-', name)          # slashes to hyphens
    name = re.sub(r'[^a-zA-Z0-9\-_.]', '', name)  # remove invalid chars
    name = name[:60]                         # truncate
    name = name.strip('-')                   # clean trailing hyphens
    if not name:
        name = "unknown"
    return f"{name}_{timestamp}.json"

class CaptureDaemon:
    def __init__(self, control_log, script_log, output_dir, terminal_id):
        self.control_log_path = control_log
        self.script_log_path = script_log
        self.output_dir = output_dir
        self.terminal_id = terminal_id

        self.current_command: Dict[str, Any] = {}
        self.script_file: Optional[TextIO] = None
        self.control_file: Optional[TextIO] = None
        self.raw_buffer: List[str] = [] # Buffer for current command output
        self.inter_command_buffer: List[str] = [] # Buffer for output between commands (prompts, etc)
        self.script_offset: int = 0

    def start(self):
        print(f"DEBUG: Starting daemon for terminal {self.terminal_id}")

        # Handle termination gracefully
        import signal
        def handle_sigterm(signum, frame):
            print("DEBUG: Received SIGTERM, shutting down...")
            self.shutdown()
            sys.exit(0)
        signal.signal(signal.SIGTERM, handle_sigterm)

        # Create the control log file so hooks can append to it immediately
        with open(self.control_log_path, 'a') as f:
            pass  # Just ensure it exists
        self.control_file = open(self.control_log_path, 'r')
        print(f"DEBUG: Control log ready: {self.control_log_path}")

        # Signal readiness so capture-start knows we're listening
        ready_path = os.path.join(os.path.dirname(self.control_log_path), f"{self.terminal_id}.ready")
        with open(ready_path, 'w') as f:
            f.write("ready")

        print(f"Daemon started for {self.terminal_id}")
        sys.stdout.flush()

        try:
            while True:
                self.loop()
                time.sleep(0.1)
        except KeyboardInterrupt:
            self.shutdown()

    def loop(self):
        # 1. Read new lines from control log
        if self.control_file:
            for line in self.control_file:
                line = line.strip()
                if line:
                    print(f"DEBUG: Control message: {line}")
                    sys.stdout.flush()
                    self.process_control_message(line)

        # 2. Read from script log
        self.read_script_log()

    def read_script_log(self):
        if not self.script_file:
            if os.path.exists(self.script_log_path):
                try:
                    # Start from beginning (offset 0) to ensure we catch the very first command!
                    self.script_file = open(self.script_log_path, 'r', errors='replace')
                    print(f"DEBUG: Opened script log at offset 0")
                except OSError:
                    return
            else:
                return

        new_data = self.script_file.read()
        if new_data:
            if self.current_command:
                self.raw_buffer.append(new_data)
                self.update_live_json()
            else:
                # Between commands: store as inter-command output (like prompts)
                self.inter_command_buffer.append(new_data)

    def process_control_message(self, message):
        parts = message.split('|')
        if not parts:
            return

        msg_type = parts[0]
        
        if msg_type == 'CMD_START':
            # CMD_START|timestamp_ns|cwd|command(b64)
            if len(parts) < 4: return
            start_ts_ns = parts[1]
            cwd = parts[2]
            cmd_b64 = parts[3]
            try:
                cmd = base64.b64decode(cmd_b64).decode('utf-8')
            except Exception:
                cmd = "ERROR_DECODING"

            timestamp = int(start_ts_ns) // 1000000000
            
            self.current_command = {
                'id': generate_filename(cmd, timestamp).rsplit('.', 1)[0],
                'cmd': cmd,
                'cwd': cwd,
                'timestamp_start': timestamp,
                'terminal_id': self.terminal_id,
                'is_running': True,
                'output_raw': "",
                'output_clean': ""
            }
            
            # We NO LONGER prepend inter_command_buffer (the prompt) to avoid artifacts.
            # The user just wants the command output.
            self.raw_buffer = [] 
            self.inter_command_buffer = [] # Clear it anyway to stop it growing
            
            # Write initial JSON
            self.write_json(self.current_command)

        elif msg_type == 'CMD_END':
             # CMD_END|start_ts|end_ts|exit_code
            if len(parts) < 4: return
            end_ts_ns = parts[2]
            try:
                exit_code = int(parts[3])
            except ValueError:
                exit_code = 255 # unknown
            
            if self.current_command:
                # Read final output bytes with a small delay for flush
                time.sleep(0.12) # Increased slightly for slow terminal flushes
                self.read_script_log()

                self.current_command['is_running'] = False
                self.current_command['timestamp_end'] = int(end_ts_ns) // 1000000000
                self.current_command['exit_code'] = exit_code
                self.current_command['duration_ms'] = (int(end_ts_ns) - int(parts[1])) // 1000000
                
                # Finalize output
                full_raw = "".join(self.raw_buffer)
                self.current_command['output_raw'] = full_raw
                self.current_command['output_clean'] = clean_command_output(full_raw, self.current_command['cmd'])
                self.current_command['line_count'] = self.current_command['output_clean'].count('\n')
                self.current_command['byte_count'] = len(full_raw)
                
                self.write_json(self.current_command)
                self.current_command = {}
                self.raw_buffer = []

    def update_live_json(self):
        if not self.current_command or 'id' not in self.current_command: return
        full_raw = "".join(self.raw_buffer)
        self.current_command['output_raw'] = full_raw
        self.current_command['output_clean'] = clean_command_output(full_raw, self.current_command['cmd'])
        self.current_command['line_count'] = self.current_command['output_clean'].count('\n')
        self.write_json(self.current_command)

    def write_json(self, data):
        if not data: return
        filename = f"{data['id']}.json"
        path = os.path.join(self.output_dir, filename)
        temp_path = path + ".tmp"
        
        try:
            with open(temp_path, 'w') as f:
                json.dump(data, f, indent=2)
            os.rename(temp_path, path)
        except Exception as e:
            print(f"Error writing JSON: {e}")

    def shutdown(self):
        if self.current_command and 'id' in self.current_command:
            self.current_command['is_running'] = False
            self.write_json(self.current_command)
        if self.script_file:
            self.script_file.close()
        if self.control_file:
            self.control_file.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument('--control-log', required=True)
    parser.add_argument('--script-log', required=True)
    parser.add_argument('--output-dir', required=True)
    parser.add_argument('--terminal-id', required=True)
    args = parser.parse_args()

    daemon = CaptureDaemon(args.control_log, args.script_log, args.output_dir, args.terminal_id)
    daemon.start()
