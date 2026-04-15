from typing import List, Optional, Dict, Any, TypedDict


class NormalizedCommand(TypedDict, total=False):
    """Canonical schema for command records.

    Required: id, cmd, timestamp_start, is_running, exit_code
    Required on detail view: output_clean
    Optional: cwd, terminal_id, timestamp_end, duration_ms, line_count, byte_count
    """
    id: str
    cmd: str
    timestamp_start: float
    is_running: bool
    exit_code: Optional[int]
    output_clean: str
    cwd: Optional[str]
    terminal_id: Optional[str]
    timestamp_end: Optional[float]
    duration_ms: Optional[int]
    line_count: Optional[int]
    byte_count: Optional[int]


class BaseAdapter:
    """Base class for all source adapters."""

    adapter_type: str = ""

    def __init__(self, terminal_dir: str, config: Dict[str, Any]):
        self.terminal_dir = terminal_dir
        self.config = config

    def list_commands(self) -> List[NormalizedCommand]:
        """Return all commands sorted by timestamp_start.
        Output fields (output_clean) should be omitted for list view efficiency.
        """
        raise NotImplementedError

    def get_command(self, command_id: str) -> Optional[NormalizedCommand]:
        """Return full command detail including output_clean."""
        raise NotImplementedError

    def get_command_tail(self, command_id: str, offset: int) -> Optional[Dict[str, Any]]:
        """Return incremental output from offset for live-tailing.
        Returns: {id, new_output, new_offset, is_running, exit_code}
        """
        raise NotImplementedError
