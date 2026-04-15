from .base import BaseAdapter, NormalizedCommand
from .registry import register, get_adapter, load_adapter_for_terminal

# Import adapters to trigger registration
from . import bash_capture
from . import file_watcher
