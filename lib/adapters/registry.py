import os
import json
from typing import Dict, Type

from .base import BaseAdapter

_ADAPTERS: Dict[str, Type[BaseAdapter]] = {}


def register(cls: Type[BaseAdapter]) -> Type[BaseAdapter]:
    """Decorator to register an adapter class by its adapter_type."""
    _ADAPTERS[cls.adapter_type] = cls
    return cls


def get_adapter(adapter_type: str, terminal_dir: str, config: dict) -> BaseAdapter:
    """Instantiate an adapter by type name."""
    cls = _ADAPTERS.get(adapter_type)
    if cls is None:
        raise ValueError(f"Unknown adapter type: {adapter_type}")
    return cls(terminal_dir, config)


def load_adapter_for_terminal(terminal_dir: str) -> BaseAdapter:
    """Read meta.json from a terminal directory and return the appropriate adapter."""
    meta_path = os.path.join(terminal_dir, "meta.json")
    meta = {}
    if os.path.exists(meta_path):
        try:
            with open(meta_path) as f:
                meta = json.load(f)
        except Exception:
            pass

    adapter_type = meta.get("adapter_type", "bash_capture")
    adapter_config = meta.get("adapter_config", {})
    return get_adapter(adapter_type, terminal_dir, adapter_config)
