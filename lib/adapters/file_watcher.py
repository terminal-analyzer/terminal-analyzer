import os
from typing import List, Optional, Dict, Any

from .base import BaseAdapter, NormalizedCommand
from .registry import register


@register
class FileWatcherAdapter(BaseAdapter):
    """Adapter for directories containing command output files.

    Each regular file in the watched directory is treated as one command record.
    The filename (without extension) becomes the command ID and display label.
    File content becomes the command output.

    adapter_config options:
        exclude_extensions (list[str]): Extensions to skip.
                                        Default: [] (all files included)
        id_from_filename (bool):        Use filename stem as the command string.
                                        Default: True
    """

    adapter_type = "file_watcher"

    def _excluded_extensions(self) -> set:
        exts = self.config.get("exclude_extensions", [])
        return {e.lower() for e in exts}

    def _iter_files(self):
        """Yield DirEntry for all non-excluded regular files, sorted by mtime."""
        excluded = self._excluded_extensions()
        try:
            entries = sorted(os.scandir(self.terminal_dir), key=lambda e: e.stat().st_mtime)
        except OSError:
            return
        for entry in entries:
            if not entry.is_file():
                continue
            _, ext = os.path.splitext(entry.name)
            if ext.lower() in excluded:
                continue
            yield entry

    def _file_to_id(self, entry) -> str:
        """Derive a stable ID from the filename."""
        stem, _ = os.path.splitext(entry.name)
        return stem

    def _normalize_entry(self, entry, include_output: bool) -> NormalizedCommand:
        stat = entry.stat()
        file_id = self._file_to_id(entry)
        cmd_str = file_id if self.config.get("id_from_filename", True) else entry.name

        # Use injected terminal_id if available, otherwise fallback to dirname
        terminal_id = self.config.get("terminal_id", os.path.basename(self.terminal_dir))

        record: NormalizedCommand = {
            "id": file_id,
            "cmd": cmd_str,
            "timestamp_start": stat.st_mtime,
            "timestamp_end": stat.st_mtime,
            "is_running": False,
            "exit_code": 0,
            "cwd": self.terminal_dir,
            "terminal_id": terminal_id,
            "line_count": None,
            "byte_count": stat.st_size,
        }

        if include_output:
            try:
                with open(entry.path, "r", errors="replace") as f:
                    content = f.read()
            except OSError:
                content = ""
            record["output_clean"] = content
            record["line_count"] = content.count("\n")

        return record

    def list_commands(self) -> List[NormalizedCommand]:
        """Return all matching files as command records (no output_clean)."""
        return [self._normalize_entry(e, include_output=False) for e in self._iter_files()]

    def get_command(self, command_id: str) -> Optional[NormalizedCommand]:
        """Return full detail for a single file by its stem ID."""
        # Since we don't know the extension, we have to scan for a matching stem.
        for entry in self._iter_files():
            if self._file_to_id(entry) == command_id:
                return self._normalize_entry(entry, include_output=True)
        return None

    def get_command_tail(self, command_id: str, offset: int) -> Optional[Dict[str, Any]]:
        """Files are static — return full content from offset."""
        cmd = self.get_command(command_id)
        if cmd is None:
            return None
        output = cmd.get("output_clean", "")
        return {
            "id": cmd["id"],
            "new_output": output[offset:],
            "new_offset": len(output),
            "is_running": False,
            "exit_code": cmd.get("exit_code"),
        }
