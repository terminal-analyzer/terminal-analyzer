import os
import glob
import json
from typing import List, Optional, Dict, Any

from .base import BaseAdapter, NormalizedCommand
from .registry import register


@register
class BashCaptureAdapter(BaseAdapter):
    """Adapter for bash terminal capture data produced by capture-daemon.py."""

    adapter_type = "bash_capture"

    def list_commands(self) -> List[NormalizedCommand]:
        commands = []
        for cmd_file in glob.glob(os.path.join(self.terminal_dir, "*.json")):
            if cmd_file.endswith("meta.json"):
                continue
            try:
                with open(cmd_file) as f:
                    raw = json.load(f)
                commands.append(self._normalize(raw, include_output=False))
            except Exception:
                continue
        commands.sort(key=lambda c: c["timestamp_start"])
        return commands

    def get_command(self, command_id: str) -> Optional[NormalizedCommand]:
        path = os.path.join(self.terminal_dir, f"{command_id}.json")
        if not os.path.exists(path):
            return None
        with open(path) as f:
            raw = json.load(f)
        return self._normalize(raw, include_output=True)

    def get_command_tail(self, command_id: str, offset: int) -> Optional[Dict[str, Any]]:
        cmd = self.get_command(command_id)
        if cmd is None:
            return None
        output = cmd.get("output_clean", "")
        return {
            "id": cmd["id"],
            "new_output": output[offset:],
            "new_offset": len(output),
            "is_running": cmd["is_running"],
            "exit_code": cmd.get("exit_code"),
        }

    def _normalize(self, raw: dict, include_output: bool) -> NormalizedCommand:
        """Normalize a raw JSON record into the canonical schema."""
        # Output fallback chain: output_clean -> output_raw -> output
        output_clean = raw.get("output_clean") or raw.get("output_raw") or raw.get("output", "")

        line_count = raw.get("line_count")
        if line_count is None:
            line_count = output_clean.count("\n")

        result: NormalizedCommand = {
            "id": raw["id"],
            "cmd": raw.get("cmd", ""),
            "timestamp_start": raw.get("timestamp_start", 0),
            "is_running": raw.get("is_running", False),
            "exit_code": raw.get("exit_code"),
            "cwd": raw.get("cwd"),
            "terminal_id": raw.get("terminal_id"),
            "timestamp_end": raw.get("timestamp_end"),
            "duration_ms": raw.get("duration_ms"),
            "line_count": line_count,
            "byte_count": raw.get("byte_count"),
        }

        if include_output:
            result["output_clean"] = output_clean

        return result
